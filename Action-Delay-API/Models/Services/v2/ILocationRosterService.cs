using Action_Delay_API.Models.API.Responses.DTOs;

namespace Action_Delay_API.Models.Services.v2
{
    public interface ILocationRosterService
    {
        /// <summary>
        /// Per-location roster verdicts keyed by location name (case-insensitive), or null when the roster
        /// is disabled, unreachable with nothing recent cached, or not serving measurements.
        /// </summary>
        public Task<IReadOnlyDictionary<string, LocationRosterResponse>?> GetRoster(CancellationToken token);
    }
}
