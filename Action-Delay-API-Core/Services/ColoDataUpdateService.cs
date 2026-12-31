using Action_Delay_API_Core.Services.Locations;
using Action_Delay_API_Core.Broker.ColoData;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using System.Net;

namespace Action_Delay_API_Core.Services
{
    public class ColoDataUpdateService : IColoDataUpdateService
    {
        private readonly LocalConfig _config;
        private readonly ILogger _logger;
        private readonly IColoDataBroker _coloData;
        private readonly ActionDelayDatabaseContext _context;
        private readonly IQueue _queue;




        public ColoDataUpdateService(LocalConfig baseConfigurationOptions, ILogger<ColoDataUpdateService> logger, ActionDelayDatabaseContext context, IColoDataBroker coloDataBroker, IQueue queue, ILocationProvider locationProvider)
        {
            _config = baseConfigurationOptions;
            _logger = logger;
            _context = context;
            _coloData = coloDataBroker;
            _queue = queue;
            _locationProvider = locationProvider;
        }

        private readonly ILocationProvider _locationProvider;

        public async Task Run()
        {
            try
            {
                await TryUpdateColoLocalDB();
                _logger.LogInformation("Successfully updated local colos DB");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error updating local colo data db");
                _context.ChangeTracker.Clear(); // rows that can't be saved would also stop the next steps' saves
            }
            try
            {
                await TryUpdateMetalLocalDB();
                _logger.LogInformation("Successfully updated local metals DB");
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Error updating local metal data db");
                _context.ChangeTracker.Clear();
            }
            // One snapshot for the whole reconcile, so the enabled and disabled passes below can't
            // disagree and leave a location missing from LocationData entirely.
            var roster = _locationProvider.GetAllLocations();

            var getAllCurrentColos = await _context.ColoData.ToListAsync();
            var getCurrentLocationData = await _context.LocationData.ToListAsync();
            _logger.LogInformation($"We got current location data: {String.Join(", ",getCurrentLocationData.Select(loc => loc.LocationName))}");
            foreach (var location in roster.Where(location => location.Disabled == false))
            {
               // The roster is the source of truth for Enabled, so apply it before the colo lookup -
               // otherwise a location that never returns a colo keeps whatever flag it had last time.
               var existingLocationData = getCurrentLocationData.FirstOrDefault(dbLocation =>
                   location.Name.Equals(dbLocation.LocationName, StringComparison.OrdinalIgnoreCase));
               if (existingLocationData != null)
                   existingLocationData.Enabled = true;

               var tryGetColoId = await RunLocation(location, CancellationToken.None);
               var tryGetLatency = await RunLatency(location, CancellationToken.None, "cloudflare.com");
               var tryGetColoInfo = getAllCurrentColos.FirstOrDefault(colo => colo.ColoId == tryGetColoId);

               if (tryGetColoInfo == null)
               {
                    _logger.LogError($"Could not get info for coloid {tryGetColoId} for {location.DisplayName ?? location.Name}, aborting update");
                    continue;
               }

               if (tryGetColoId != null)
               {
                   var tryGetCurrentLocationData =
                       getCurrentLocationData.FirstOrDefault(dbLocation =>
                           location.Name.Equals(dbLocation.LocationName, StringComparison.OrdinalIgnoreCase));
                   if (tryGetCurrentLocationData == null)
                   {
                       _logger.LogInformation(
                           $"We tried to get {location.Name}, but we couldn't find it, creating new..");
                       tryGetCurrentLocationData = new LocationData();
                       tryGetCurrentLocationData.LocationName = location.Name;
                       tryGetCurrentLocationData.FriendlyLocationName = tryGetColoInfo.FriendlyName;
                       tryGetCurrentLocationData.PathToCF = "Unk";
                       tryGetCurrentLocationData.ASN = -1;
                       tryGetCurrentLocationData.Provider = "Unk";
                       tryGetCurrentLocationData.CfLatency = -1;
                       _context.LocationData.Add(tryGetCurrentLocationData);
                   }

                   // changed!
                   if (tryGetCurrentLocationData.IATA == null ||
                       tryGetCurrentLocationData.IATA.Equals(tryGetColoInfo.IATA, StringComparison.OrdinalIgnoreCase) ==
                       false)
                   {
                       tryGetCurrentLocationData.LastChange = DateTime.UtcNow;
                   }

                   tryGetCurrentLocationData.ColoId = tryGetColoId.Value;
                   tryGetCurrentLocationData.IATA = tryGetColoInfo.IATA;
                   tryGetCurrentLocationData.ColoFriendlyLocationName = tryGetColoInfo.FriendlyName;
                   if (String.IsNullOrWhiteSpace(tryGetCurrentLocationData.Region))
                    tryGetCurrentLocationData.Region = tryGetColoInfo.CfRegionDo ?? "";
                    // FriendlyRegionName
                    if (String.IsNullOrWhiteSpace(tryGetCurrentLocationData.FriendlyRegionName))
                        tryGetCurrentLocationData.FriendlyRegionName = tryGetColoInfo.FriendlyRegionName ?? "";

                    tryGetCurrentLocationData.ColoLatitude = tryGetColoInfo.Latitude;
                   tryGetCurrentLocationData.ColoLongitude = tryGetColoInfo.Longitude;
                   tryGetCurrentLocationData.Enabled = !location.Disabled;
                   if (tryGetLatency is not null)
                       tryGetCurrentLocationData.CfLatency = tryGetLatency.Value;
                   tryGetCurrentLocationData.LastUpdate = DateTime.UtcNow;

               }

               
            }

            foreach (var location in roster.Where(location => location.Disabled))
            {
                var tryGetCurrentLocationData =
                    getCurrentLocationData.FirstOrDefault(dbLocation => location.Name == dbLocation.LocationName);
                if (tryGetCurrentLocationData != null)
                {
                    tryGetCurrentLocationData.Enabled = !location.Disabled;
                }
            }

            try
            {
                foreach (var entry in _context.ChangeTracker.Entries()
                             .Where(e => e.State == EntityState.Modified))
                {
                    entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                    entry.Property("LastEditDate").IsModified = true;
                }
            }
            catch (Exception ex)
            {
                SentrySdk.CaptureException(ex);
            }

            await _context.SaveChangesAsync();
            _logger.LogInformation($"Finished running colo data update..");
        }

        public async Task<double?> RunLatency(Location location, CancellationToken token, string hostname)
        {
            try
            {
                var newRequest = new NATSPingRequest()
                {
                    Hostname = hostname,
                    TimeoutMs = 10_000,
                    PingCount = 10
                };
                newRequest.SetDefaultsFromLocation(location);

                var tryGetResult = await _queue.Ping(newRequest, location, token);
                if (tryGetResult.IsFailed || tryGetResult.ValueOrDefault == null)
                {
                    _logger.LogInformation($"Error getting response {tryGetResult.Errors.FirstOrDefault()?.Message} from {location.DisplayName ?? location.Name}, ignoring latency..");
                    return null;
                }
                if (tryGetResult.Value.WasSuccess == false || tryGetResult.Value.ProxyFailure)
                {
                    _logger.LogInformation($"Error getting response {tryGetResult.ValueOrDefault.Info} from {location.DisplayName ?? location.Name}, ignoring latency..");
                    return null;
                }

                return tryGetResult.ValueOrDefault.ResponseTimeMsAvg;
            }
            catch (Exception ex)
            {
                SentrySdk.CaptureException(ex);
            }

            return null;
        }


        public async Task<int?> RunLocation(Location location, CancellationToken token)
        {

            var tryGetResult = await SendRequest(location, token);
            if (tryGetResult.IsFailed)
            {
                _logger.LogInformation($"Error getting response {tryGetResult.Errors.FirstOrDefault()?.Message}, aborting colo update..");
                return null;
            }
            var getResponse = tryGetResult.Value;



            //_logger.LogInformation($"One HTTP Request returned from {location.Name} - Success {getResponse.WasSuccess}");

            if (getResponse.StatusCode == HttpStatusCode.OK)
            {
                // We got the right value!
                if (getResponse.Headers.TryGetValue("colo", out var coloValue) &&
                    int.TryParse(coloValue, out var coloInt))
                {
                    _logger.LogInformation($"{location.Name} got colo {coloInt}, returning...");
                    return coloInt;
                }
                else
                {
                    _logger.LogInformation($"{location.Name} colo update invalid response, could not get colo header or was unparsable! Let's try again...");
                    return null;
                }
            }
            else
            {
                _logger.LogInformation($"{location.Name} colo update invalid response, {getResponse.StatusCode} instead of 200 / OK! Let's try again...");
                if (getResponse is { WasSuccess: false, ProxyFailure: true })
                {
                    _logger.LogInformation($"{location.Name} a non-success status code of: Bad Gateway / {getResponse.StatusCode} ABORTING colo update!!!!! Headers: {String.Join(" | ", getResponse.Headers.Select(headers => $"{headers.Key}: {headers.Value}"))}");
                    return null;
                }

                return null;
            }
        }
        public Task<Result<SerializableHttpResponse>> SendRequest(Location location, CancellationToken token)
        {
            var newRequest = new NATSHttpRequest()
            {
                Headers = new Dictionary<string, string>()
                {
                    { "User-Agent", $"Action-Delay-API {Program.VERSION} Update Colo location"},
                },
                URL = "https://debug.chaika.me",
                TimeoutMs = 10_000,
                EnableConnectionReuse = true
            };
            newRequest.SetDefaultsFromLocation(location);

            return _queue.HTTP(newRequest, location, token);
        }

        public async Task TryUpdateColoLocalDB()
        {
            var getData = await _coloData.GetColoData(CancellationToken.None);
            if (getData.IsFailed)
            {
                _logger.LogInformation($"Failed to get colo data, {getData.Errors.FirstOrDefault()?.ToString()}");
                return;
            }

            var getColoData = getData.Value;

            // One snapshot for the whole reconcile, so the enabled and disabled passes below can't
            // disagree and leave a location missing from LocationData entirely.
            var roster = _locationProvider.GetAllLocations();

            var getAllCurrentColos = await _context.ColoData.ToListAsync();

            foreach (var coloData in getColoData.Results)
            {
                var getExistingColoData = getAllCurrentColos.FirstOrDefault(colo => colo.ColoId == coloData.Id);
                if (getExistingColoData == null)
                {
                    var newInstance = new ColoData(coloData);
                    newInstance.ColoId = coloData.Id;
                    _context.ColoData.Add(newInstance);
                }
                else
                {
                    getExistingColoData.Update(coloData);
                }
            }

            try
            {
                foreach (var entry in _context.ChangeTracker.Entries()
                             .Where(e => e.State == EntityState.Modified))
                {
                    entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                    entry.Property("LastEditDate").IsModified = true;
                }
            }
            catch (Exception ex)
            {
                SentrySdk.CaptureException(ex);
            }

            await _context.SaveChangesAsync();

        }
        public async Task TryUpdateMetalLocalDB()
        {
            var getData = await _coloData.GetMetalData(CancellationToken.None);
            if (getData.IsFailed)
            {
                _logger.LogInformation($"Failed to get metal data, {getData.Errors.FirstOrDefault()?.ToString()}");
                return;
            }

            var getMetalData = getData.Value;

            var getAllCurrentMetals = await _context.MetalData.ToListAsync();

            foreach (var metalApiData in getMetalData)
            {
                if (metalApiData.Machines != null)
                {
                    foreach (var machine in metalApiData.Machines)
                    {
                        var getExistingMetalData = getAllCurrentMetals.FirstOrDefault(metal =>
                            metal.MachineID == machine.MachineId && metal.ColoId == metalApiData.ColoId);
                        if (getExistingMetalData == null)
                        {
                            var newInstance = new MetalData(machine, metalApiData.ColoId);
                            _context.MetalData.Add(newInstance);
                        }
                        else
                        {
                            getExistingMetalData.Update(machine, metalApiData.ColoId);
                        }
                    }
                }
            }
            try
            {
                foreach (var entry in _context.ChangeTracker.Entries()
                             .Where(e => e.State == EntityState.Modified))
                {
                    entry.Property("LastEditDate").CurrentValue = DateTime.UtcNow;
                    entry.Property("LastEditDate").IsModified = true;
                }
            }
            catch (Exception ex)
            {
                SentrySdk.CaptureException(ex);
            }
            await _context.SaveChangesAsync();

        }
    }
}
