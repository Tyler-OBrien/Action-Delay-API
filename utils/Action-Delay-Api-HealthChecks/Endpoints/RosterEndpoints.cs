using Action_Delay_Api_HealthChecks.Models.Roster;
using Action_Delay_Api_HealthChecks.Roster;

namespace Action_Delay_Api_HealthChecks.Endpoints
{
    public static class RosterEndpoints
    {
        public static void MapRosterEndpoints(this WebApplication app)
        {
            app.MapGet("/internal/locations", (RosterStore store, HttpContext context) =>
            {
                context.Response.Headers.CacheControl = "no-store";
                return Results.Ok(store.Current);
            });

            app.MapGet("/internal/health", (RosterStore store) =>
            {
                var current = store.Current;
                var serving = current.Status is RosterStatus.Healthy or RosterStatus.Degraded;

                return Results.Json(new
                {
                    current.Status,
                    current.StatusReason,
                    current.GeneratedAtUtc,
                    current.EnabledCount,
                    current.TotalConfigured
                }, statusCode: serving ? StatusCodes.Status200OK : StatusCodes.Status503ServiceUnavailable);
            });
        }
    }
}
