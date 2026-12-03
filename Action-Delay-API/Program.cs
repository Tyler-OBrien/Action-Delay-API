using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Serilog;
using Serilog.Events;
using Action_Delay_API.Middleware;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services;
using Microsoft.EntityFrameworkCore;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using System.Diagnostics;
using System.Reflection;
using Action_Delay_API.Models.API.Local;
using Action_Delay_API.Models.Services;
using Action_Delay_API.Models.Services.v2;
using Action_Delay_API.Services;
using Action_Delay_API.Services.v2;
using Sentry.Extensibility;
using Swashbuckle.AspNetCore.Filters;
using Action_Delay_API.Controllers.v2;
using MessagePack.Resolvers;
using MessagePack;
using Microsoft.AspNetCore.Http.Connections;

namespace Action_Delay_API;


public class Program
{
    public static async Task<int> Main(string[] args)
    {
        const string outputFormat =
            "[{Timestamp:yyyy-MM-dd HH:mm:ss.fff zzz}] [{Level:u3}] [{SourceContext}] {Message:lj} {Exception}{NewLine}";

        Log.Logger = new LoggerConfiguration().MinimumLevel.Information()
            .MinimumLevel.Override("Microsoft", LogEventLevel.Warning)
            .MinimumLevel.Override("System", LogEventLevel.Warning)
            .MinimumLevel.Override("Microsoft.Hosting.Lifetime", LogEventLevel.Information)
            .WriteTo.Async(config =>
            {
                config.File("Logs/Log.log", outputTemplate: outputFormat,
                    retainedFileCountLimit: 30,
                    rollingInterval: RollingInterval.Day);
                config.Console(outputTemplate: outputFormat);
            }).Enrich.FromLogContext().CreateLogger();
        Log.Logger.Information("Loaded SeriLog Logger");

        try
        {
            Log.Information("Starting host");
            var builtHost = BuildHost(args);

            var service =  builtHost.Services.GetRequiredService<NATSHubService>();

            using var cts = new CancellationTokenSource();
            // Without this the live updates die silently if e.g. Postgres is down at boot
            _ = Task.Run(async () =>
            {
                while (!cts.IsCancellationRequested)
                {
                    try
                    {
                        await service.Run(cts.Token);
                        return;
                    }
                    catch (Exception ex) when (!cts.IsCancellationRequested)
                    {
                        Log.Error(ex, "NATS event relay for SignalR failed, retrying in 10s");
                        try { await Task.Delay(TimeSpan.FromSeconds(10), cts.Token); }
                        catch (OperationCanceledException) { return; }
                    }
                    catch (OperationCanceledException)
                    {
                        return;
                    }
                }
            });
            
            await builtHost.RunAsync();
            await cts.CancelAsync();
            return 0;
        }
        catch (Exception e)
        {
            Log.Fatal(e, "Host terminated unexpectedly");
            return 1;
        }
        finally
        {
            await Log.CloseAndFlushAsync();
        }
    }

    public static WebApplication BuildHost(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);


        IConfiguration configuration = builder.Configuration.GetSection("Base");
        var apiConfiguration = configuration.Get<APIConfig>();
        builder.Services.AddHybridCache();
        builder.Services.Configure<APIConfig>(configuration);

        var newLocalConfig = new LocalConfig()
        {
            ClickhouseConnectionString = apiConfiguration.ClickhouseConnectionString,
            PostgresConnectionString = apiConfiguration.PostgresConnectionString,
            NATSConnectionURL = apiConfiguration.NATSConnectionURL,
            SendClickhouseResultsToNATS = apiConfiguration.SendClickhouseResultsToNATS
        };

        builder.Services.AddSingleton<LocalConfig>(newLocalConfig);


        builder.Host.UseSerilog();
#if !DEBUG // Annoying to get Sentry errors from Dev Env
        if (string.IsNullOrWhiteSpace(apiConfiguration.SENTRY_DSN) == false)
            builder.WebHost.UseSentry(options =>
            {
                options.Dsn = apiConfiguration.SENTRY_DSN;
                options.SendDefaultPii = true;
                options.AttachStacktrace = true;
                options.MaxRequestBodySize = RequestSize.Always;
                options.MinimumBreadcrumbLevel = LogLevel.Debug;
                options.MinimumEventLevel = LogLevel.Error;
                // SendDefaultPii attaches request headers: the external job API key and, behind nginx/Cloudflare, visitor IPs
                string[] scrubbedHeaders = ["APIKEY", "X-Forwarded-For", "X-Real-IP", "CF-Connecting-IP", "True-Client-IP"];
                options.SetBeforeSend((sentryEvent, _) =>
                {
                    var headers = sentryEvent.Request?.Headers;
                    if (headers != null)
                        foreach (var key in headers.Keys.Where(key => scrubbedHeaders.Contains(key, StringComparer.OrdinalIgnoreCase)).ToList())
                            headers.Remove(key);
                    return sentryEvent;
                });
            });
#endif


        builder.Services.AddScoped<ICacheJobService, CacheJobService>();

        builder.Services.AddControllers().AddJsonOptions(options =>
        {
            options.JsonSerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull;
        });

        // Learn more about configuring Swagger/OpenAPI at https://aka.ms/aspnetcore/swashbuckle  

        builder.Services.AddEndpointsApiExplorer();
        builder.Services.AddSwaggerGen(options =>
        {
            options.EnableAnnotations();
            options.ExampleFilters();
            options.OperationFilter<AddResponseHeadersFilter>();
            /*
            options.AddServer(new OpenApiServer()
            {
                Url = "https://delay.cloudflare.chaika.me"
            });
            */
        });
        builder.Services.AddSwaggerExamplesFromAssemblyOf(typeof(Program));


        builder.WebHost.UseKestrel(options => { options.AddServerHeader = false;  });

        builder.Services.AddDbContextPool<ActionDelayDatabaseContext>(options =>
        {
            options.UseNpgsql(apiConfiguration.PostgresConnectionString);
        });

        builder.Services.AddSingleton<IClickHouseService, ClickHouseService>();
        builder.Services.AddScoped<ICompatibleJobAnalyticsService, CompatibleJobAnalyticsService>();
        builder.Services.AddScoped<IQuickAPIService, QuickAPIService>();
        builder.Services.AddScoped<ICacheSingletonService, CacheSingletonService>();
        builder.Services.AddScoped<IAnalyticsService, AnalyticsService>();
        builder.Services.AddScoped<IColoDataService, ColoDataService>();
        builder.Services.AddScoped<IJobDataService, JobDataService>();
        builder.Services.AddScoped<ILocationDataService, LocationDataService>();
        builder.Services.AddSingleton(TimeProvider.System);
        builder.Services.AddSingleton<ILocationRosterService, LocationRosterService>();
        builder.Services.AddHttpClient(LocationRosterService.HttpClientName, client => client.Timeout = TimeSpan.FromSeconds(2));
        builder.Services.AddScoped<IExternalJobService, ExternalJobService>();
        builder.Services.AddScoped<IIncidentService, IncidentService>();


        builder.Services.AddScoped<JSONErrorMiddleware>();
        builder.Services.Configure<ApiBehaviorOptions>(options =>
        {
            options.InvalidModelStateResponseFactory = ctx => new ModelStateFilterJSON();
        });


       builder.Services.AddSignalR(options =>
           {
               options.MaximumReceiveMessageSize = 1024;
               options.StreamBufferCapacity = 1;
           })
            .AddMessagePackProtocol();

        builder.Services.AddSingleton<NATSHubService>();

        //builder.Services.AddScoped<IPrometheusStatsCollector, PrometheusStatsCollector>();

        var app = builder.Build();


        app.Use(next => async context =>
        {
            var stopWatch = new Stopwatch();
            stopWatch.Start();

            context.Response.OnStarting(() =>
            {
                stopWatch.Stop();
                context.Response.Headers.Append("X-ResponseTime-Ms", stopWatch.ElapsedMilliseconds.ToString());
                context.Response.Headers.Append("X-Action-Delay-API-Version", Assembly.GetEntryAssembly().GetName().Version.ToString());
                // Lets the website read which region served it; X-Location-Header itself is added by each region's nginx.
                context.Response.Headers.Append("Access-Control-Expose-Headers", "X-Location-Header, X-ResponseTime-Ms, X-Action-Delay-API-Version");
                return Task.CompletedTask;
            });

            await next(context);
        });




        //var serviceProvider = app.Services.GetRequiredService<IServiceProvider>();

        /*
        if (apiConfiguration.Prometheus_Metrics_Port != default)
        {
            Log.Logger.Information($"Enabling Prometheus Metrics at port {apiConfiguration.Prometheus_Metrics_Port}.");
            app.UseMetricServer(apiConfiguration.Prometheus_Metrics_Port);
            Metrics.DefaultRegistry.AddBeforeCollectCallback(async (token) =>
            {
                try
                {
                    using var newScope = serviceProvider.CreateScope();
                    await newScope.ServiceProvider.GetRequiredService<IPrometheusStatsCollector>().AddStats(token);
                }
                // Otherwise Prometheus swallowes these exceptions :(
                catch (Exception ex)
                {
                    SentrySdk.CaptureException(ex);
                    Serilog.Log.Logger.Error(ex, "Error when trying to execute AddBeforeCollectCallBack Prometheus callback");
                }
            });
        }
        */



        app.UseSwagger();
        app.UseSwaggerUI();

        // Configure the HTTP request pipeline.
        if (!app.Environment.IsDevelopment()) app.UseHttpsRedirection();


        app.UseMiddleware<JSONErrorMiddleware>();

        app.UseAuthorization();

        app.MapControllers();

        // Liveness probe for Blue/Green cutover (bluegreen.sh curls this on the dark slot).
        app.MapGet("/health", () => Results.Ok("healthy")).AllowAnonymous();

        app.MapHub<JobSignalRHub>("/v2/jobs/signalr", options =>
        {
            options.Transports = HttpTransportType.WebSockets;
        } );

        //if (apiConfiguration.Prometheus_Metrics_Port != default) app.UseHttpMetrics();

        return app;
    }
}