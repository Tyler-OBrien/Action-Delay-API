using System.Diagnostics;
using System.Linq.Dynamic.Core;
using System.Reflection;
using System.Text.Json;
using Microsoft.Extensions.Options;
using Action_Delay_API_Core.Models.Database.Postgres;
using Microsoft.EntityFrameworkCore;
using Action_Delay_API_Sync.Config;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace Action_Delay_API_Sync
{
    public class Worker : BackgroundService
    {
        private readonly ILogger<Worker> _logger;
        private readonly LocalSyncConfig _config;







        public Worker(ILogger<Worker> logger, IOptions<LocalSyncConfig> config)
        {
            _logger = logger;
            _config = config.Value;
        }

        // Single-file builds have an empty Assembly.Location, so use the app directory instead.
        public static string lastCacheDatesFile = Path.Combine(AppContext.BaseDirectory, "lastCacheDates.json");

        // A run that never finishes (2026-11-04: one thread spun at 100% CPU for 3+ hours) can't be
        // cancelled from inside, so a separate thread kills the process and systemd restarts it.
        private static readonly TimeSpan HangTimeout = TimeSpan.FromMinutes(10);
        private long _lastRunFinishedTicks = DateTime.UtcNow.Ticks;

        // Incremental runs re-read this much before the last run, for clock skew between hosts and
        // rows committed after their LastEditDate. A full reconcile re-reads everything, which fills
        // any gap an incremental run left (a missed row is otherwise never pulled again).
        private static readonly TimeSpan IncrementalOverlap = TimeSpan.FromMinutes(2);
        private static readonly TimeSpan FullReconcileInterval = TimeSpan.FromHours(6);
        private DateTime _lastFullReconcile = DateTime.MinValue;

        private void StartWatchdog()
        {
            var thread = new Thread(() =>
            {
                while (true)
                {
                    Thread.Sleep(TimeSpan.FromSeconds(30));
                    var since = DateTime.UtcNow - new DateTime(Interlocked.Read(ref _lastRunFinishedTicks), DateTimeKind.Utc);
                    if (since > HangTimeout)
                    {
                        _logger.LogCritical("No sync run has finished in {Minutes} minutes, exiting so the service restarts", (int)since.TotalMinutes);
                        Serilog.Log.CloseAndFlush();
                        Environment.FailFast($"Sync run hung for {since}");
                    }
                }
            }) { IsBackground = true, Name = "Sync watchdog" };
            thread.Start();
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            StartWatchdog();

            try
            {
                if (File.Exists(lastCacheDatesFile))
                    lastCacheDates =
                        System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, DateTime>>(
                            File.ReadAllText(lastCacheDatesFile));
            }
            catch (Exception)
            {
                
                lastCacheDates = new Dictionary<string, DateTime>();
            }
            var optionsBuilderSrc = new DbContextOptionsBuilder<ActionDelayDatabaseContext>();
            var optionsBuilderDst = new DbContextOptionsBuilder<ActionDelayDatabaseContext>();
            optionsBuilderSrc.UseNpgsql(_config.PostgresConnectionStringSrc);
            optionsBuilderDst.UseNpgsql(_config.PostgresConnectionStringDst);



            var dbContextPoolSrc = new PooledDbContextFactory<ActionDelayDatabaseContext>(optionsBuilderSrc.Options);
            var dbContextPoolDst = new PooledDbContextFactory<ActionDelayDatabaseContext>(optionsBuilderDst.Options);

            while (!stoppingToken.IsCancellationRequested)
            {
                if (_logger.IsEnabled(LogLevel.Information))
                {
                    _logger.LogInformation("Worker running at: {time}", DateTimeOffset.Now);
                }
                try
                {



                    await using ActionDelayDatabaseContext dbContextSrc = dbContextPoolSrc.CreateDbContext();
                    await using ActionDelayDatabaseContext dbContextDst = dbContextPoolDst.CreateDbContext();

                    if (DateTime.UtcNow - _lastFullReconcile > FullReconcileInterval)
                    {
                        _logger.LogInformation("Full reconcile: re-reading every table");
                        lastCacheDates.Clear();
                        _lastFullReconcile = DateTime.UtcNow;
                    }

                    await RunAsync(dbContextSrc, dbContextDst);

                    try
                    {
                        await File.WriteAllTextAsync(lastCacheDatesFile, JsonSerializer.Serialize(lastCacheDates), stoppingToken);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogError(ex, "Issue with saving last cache dates");
                    }

                }
                catch (Exception ex)
                {
                    _logger.LogCritical(ex, "Error in Sync Run");
                }
                finally
                {
                    Interlocked.Exchange(ref _lastRunFinishedTicks, DateTime.UtcNow.Ticks);
                    _logger.LogInformation(
                        $"Finished Sync Run");
                }
                await Task.Delay(10_000, stoppingToken);
            }
        }

        public static DateTime _lastSyncBigTables = DateTime.MinValue;

        public async Task RunAsync(ActionDelayDatabaseContext src, ActionDelayDatabaseContext dst)
        {
            int rowsPulled = 0;
            Stopwatch stopWatch = Stopwatch.StartNew();
            var excludingList = new List<Type>() { typeof(MetalData) };

            // Get all DbSet properties from the source context
            var dbSetProperties = src.GetType()
                .GetProperties()
                .Where(p => p.PropertyType.IsGenericType &&
                            p.PropertyType.GetGenericTypeDefinition() == typeof(DbSet<>));

            if (DateTime.UtcNow - _lastSyncBigTables > TimeSpan.FromMinutes(10))
            {
                // it's been 10 minutes since last sync of big tables
                _lastSyncBigTables = DateTime.UtcNow;
            }
            else
            {
                // strip big tables..
                excludingList.AddRange(new List<Type>()
                {
                    typeof(LocationData),
                    typeof(ColoData),
                });
            }



            foreach (var property in dbSetProperties)
            {
                string betterTypeName = null;
                try
                {
                    var getGenericTypeDefinition = property.PropertyType.GetGenericArguments()[0];
                    betterTypeName = getGenericTypeDefinition.Name;
                    if (excludingList.Contains(getGenericTypeDefinition))
                        continue; // skip

                    var srcDbSet = (dynamic)property.GetValue(src);
                    var dstDbSet = (dynamic)property.GetValue(dst);

                    rowsPulled += await SyncSet(srcDbSet, dstDbSet, dst);
                }
                catch (Exception ex)
                {
                    _logger.LogCritical(ex, $"Error syncing {betterTypeName ?? property.Name}");
                }
            }

            // no save yet...
            var getEntries = dst.ChangeTracker.Entries();
            var changeCount = getEntries.Count(e => e.State == EntityState.Added
                                                    || e.State == EntityState.Modified
                                                    || e.State == EntityState.Deleted);

            try
            {
                foreach (var entry in dst.ChangeTracker.Entries()
                             .Where(e => e.State == EntityState.Added
                                         || e.State == EntityState.Modified
                                         || e.State == EntityState.Deleted))
                {
                    entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                    entry.Property("LastEditDate").IsModified = true;
                }
            }
            catch (Exception ex)
            {
                SentrySdk.CaptureException(ex);
            }

            await dst.SaveChangesAsync();
            _logger.LogInformation($"Updated {changeCount} rows, {stopWatch.ElapsedMilliseconds}ms, pulled {rowsPulled} rows!");
        }

        public Dictionary<string, DateTime> lastCacheDates = new Dictionary<string, DateTime>();

        public Dictionary<string, List<object>> objectsCache = new Dictionary<string, List<object>>();

        public async Task<int> SyncSet<T>(DbSet<T> src, DbSet<T> dst, ActionDelayDatabaseContext dstContext) where T : class
        {
            int rowsPulled = 0;
            DateTime lastSyncDate = DateTime.MinValue;

            if (lastCacheDates.TryGetValue(src.EntityType.Name, out var lastCacheDate))
                lastSyncDate = lastCacheDate - IncrementalOverlap;

            List<T> objectCache = new List<T>();
            lastCacheDates[src.EntityType.Name] = DateTime.UtcNow;

            var srcObjs = await src.Where("LastEditDate >= @0", lastSyncDate).ToListAsync();
            rowsPulled += srcObjs.Count;
            if (objectsCache.TryGetValue(src.EntityType.Name, out var foundObjects))
            {
                objectCache = foundObjects.Cast<T>().ToList();
                dst.AttachRange(objectCache);
            }
            else
            {
                objectCache = await dst.ToListAsync(); // pull into cache 
                objectsCache[src.EntityType.Name] = objectCache.Cast<object>().ToList();
                rowsPulled += objectCache.Count;
            }



            foreach (var srcObj in srcObjs)
            {
                // Find the primary key value of the source object.
                var primaryKey = src.Entry(srcObj).Metadata.FindPrimaryKey();

                // Extract primary key values, handling both single and composite keys
                var primaryKeyValues = primaryKey.Properties
                    .Select(p => p.PropertyInfo.GetValue(srcObj))
                    .ToArray();


                // Find the corresponding object in the destination context.
                var dstObj = await dst.FindAsync(primaryKeyValues);
                
                if (dstObj != null)
                {
                    // Update the destination object with the values from the source object.
                    var entry = dst.Entry(dstObj);
                    entry.CurrentValues.SetValues(srcObj);
                    // The destination stamps its own LastEditDate on save, so it never matches the
                    // source's: a row where nothing else changed is a re-read, not an edit.
                    if (entry.State == EntityState.Modified &&
                        entry.Properties.Where(p => p.IsModified).All(p => p.Metadata.Name == "LastEditDate"))
                        entry.State = EntityState.Unchanged;
                }
                else
                {
                    // If the object doesn't exist in the destination, add it.
                    await dst.AddAsync(srcObj);
                    objectCache.Add(srcObj);
                }
            }

            return rowsPulled;
        }
    }
}
