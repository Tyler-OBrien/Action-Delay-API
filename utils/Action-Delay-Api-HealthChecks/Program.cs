using System.Net;
using System.Text.Json.Serialization;
using Action_Delay_Api_HealthChecks.Alerting;
using Action_Delay_Api_HealthChecks.Broker;
using Action_Delay_Api_HealthChecks.Endpoints;
using Action_Delay_Api_HealthChecks.Roster;
using Polly;
using Polly.Extensions.Http;
using Sentry.Extensions.Logging;
using Sentry.Extensions.Logging.Extensions.DependencyInjection;
using Serilog;
using Serilog.Events;

namespace Action_Delay_Api_HealthChecks
{
    public class Program
    {
        private const string outputFormat =
            "[{Timestamp:yyyy-MM-dd HH:mm:ss.fff zzz}] [{Level:u3}] [{SourceContext}] {Message:lj} {Exception}{NewLine}";

        public static async Task<int> Main(string[] args)
        {
            // Loopback binding is the ONLY access control on the roster endpoint. The aspnet image ships
            // ASPNETCORE_URLS=http://+:8080 and Kestrel's Listen() is additive, not exclusive, so leaving
            // an inherited value in place would silently publish the roster on every interface.
            Environment.SetEnvironmentVariable("ASPNETCORE_URLS", string.Empty);

            Log.Logger = new LoggerConfiguration().MinimumLevel.Information()
                .MinimumLevel.Override("Microsoft", LogEventLevel.Warning)
                .MinimumLevel.Override("System", LogEventLevel.Warning)
                .MinimumLevel.Override("System.Net.Http.HttpClient", LogEventLevel.Warning)
                .MinimumLevel.Override("Microsoft.Hosting.Lifetime", LogEventLevel.Information)
                .WriteTo.File("Logs/Log.log", outputTemplate: outputFormat,
                    restrictedToMinimumLevel: LogEventLevel.Information, retainedFileCountLimit: 10,
                    rollingInterval: RollingInterval.Day)
                .WriteTo.Console(outputTemplate: outputFormat, restrictedToMinimumLevel: LogEventLevel.Information)
                .Enrich.FromLogContext().CreateLogger();
            Log.Logger.Information("Loaded SeriLog Logger");
            TaskScheduler.UnobservedTaskException += TaskSchedulerOnUnobservedTaskException;

            try
            {
                var builder = WebApplication.CreateBuilder(args);
                builder.Logging.ClearProviders();
                builder.Logging.AddSerilog(Log.Logger, true);

                IConfiguration configuration = builder.Configuration.GetSection("Base");
                var baseConfiguration = configuration.Get<LocalConfig>() ?? new LocalConfig();
                baseConfiguration.Roster ??= new RosterOptions();
                builder.Services.Configure<LocalConfig>(configuration);
                builder.Services.AddSingleton<LocalConfig>(baseConfiguration);
                builder.Services.AddSingleton(baseConfiguration.Roster);

                if (String.IsNullOrWhiteSpace(baseConfiguration.SENTRY_DSN) == false)
                {
                    builder.Services.Configure<SentryLoggingOptions>(options =>
                    {
                        options.Dsn = baseConfiguration.SENTRY_DSN;
                        options.SendDefaultPii = true;
                        options.AttachStacktrace = true;
                        options.MinimumBreadcrumbLevel = LogLevel.Debug;
                        options.MinimumEventLevel = LogLevel.Error;
                        options.TracesSampleRate = 1.0;
                        options.DefaultTags.Add("Location", baseConfiguration.LocationName ?? "unknown");
                        options.CaptureFailedRequests = false;
                    });
                    builder.Services.AddSentry<SentryLoggingOptions>();
                }

                builder.WebHost.ConfigureKestrel(kestrel =>
                    kestrel.Listen(IPAddress.Parse(baseConfiguration.Roster.ListenAddress),
                        baseConfiguration.Roster.ListenPort));

                // PascalCase so a curl of the endpoint lines up with appsettings.json by eye.
                builder.Services.ConfigureHttpJsonOptions(options =>
                {
                    options.SerializerOptions.PropertyNamingPolicy = null;
                    options.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
                });

                builder.Services.AddSingleton<NATSQueue>();
                builder.Services.AddSingleton<RosterStore>();
                builder.Services.AddSingleton<LocationProber>();
                builder.Services.AddSingleton<RosterStateRepository>();
                builder.Services.AddSingleton<RosterAlerter>();

                builder.Services.AddHttpClient<SlackWebhookBroker>()
                    .SetHandlerLifetime(TimeSpan.FromMinutes(5))
                    .AddPolicyHandler(GetRetryPolicy());

                builder.Services.AddHostedService<Worker>();

                var app = builder.Build();
                app.MapRosterEndpoints();

                Log.Logger.Information(
                    $"Roster endpoint listening on http://{baseConfiguration.Roster.ListenAddress}:{baseConfiguration.Roster.ListenPort}/internal/locations");

                await app.RunAsync();
                return 0;
            }
            catch (Exception ex)
            {
                Log.Fatal(ex, "Host terminated unexpectedly");
                return 1;
            }
            finally
            {
                await Log.CloseAndFlushAsync();
            }
        }

        private static void TaskSchedulerOnUnobservedTaskException(object? sender, UnobservedTaskExceptionEventArgs e)
        {
            Log.Logger.Error(e.Exception, "[ERROR] Unobserved Error");
            e.SetObserved();
        }

        private static IAsyncPolicy<HttpResponseMessage> GetRetryPolicy()
        {
            return HttpPolicyExtensions
                .HandleTransientHttpError()
                .WaitAndRetryAsync(6, retryAttempt => TimeSpan.FromMilliseconds(Math.Max(50, retryAttempt * 50)));
        }
    }
}
