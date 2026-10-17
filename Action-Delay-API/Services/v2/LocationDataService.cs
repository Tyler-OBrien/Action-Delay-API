using Action_Delay_API.Models.API.Responses;
using Action_Delay_API.Models.API.Responses.DTOs;
using Action_Delay_API.Models.Services.v2;
using Action_Delay_API_Core.Models.Database.Postgres;
using FluentResults;
using Microsoft.EntityFrameworkCore;

namespace Action_Delay_API.Services.v2;

public class LocationDataService : ILocationDataService
{
    private readonly ICacheSingletonService _cacheSingletonService;
    private readonly ILocationRosterService _locationRoster;
    private readonly ActionDelayDatabaseContext _genericServersContext;

    private readonly ILogger _logger;


    public LocationDataService(ActionDelayDatabaseContext genericServersContext, ILogger<LocationDataService> logger,
        ICacheSingletonService cacheSingletonService, ILocationRosterService locationRoster)
    {
        _cacheSingletonService = cacheSingletonService;
        _locationRoster = locationRoster;
        _genericServersContext = genericServersContext;
        _logger = logger;
    }


    public async Task<Result<DataResponse<LocationDataResponse[]>>> GetLocations(CancellationToken token)
    {
        var locations = (await _genericServersContext.LocationData.ToListAsync(token))
            .Select(LocationDataResponse.FromLocationData).ToArray();
        await AttachRoster(locations, token);
        return new DataResponse<LocationDataResponse[]>(locations);
    }

    public async Task<Result<DataResponse<LocationDataResponse>>> GetLocation(string locationName,
        CancellationToken token)
    {
        if (await _cacheSingletonService.DoesLocationExist(locationName, token) == false)
            return Result.Fail(new ErrorResponse(404,
                "Could not find location", "location_not_found"));

        var tryGetLocation =
            await _genericServersContext.LocationData.FirstOrDefaultAsync(job => job.LocationName == locationName,
                token);
        if (tryGetLocation == null)
        {
            return Result.Fail(new ErrorResponse(404,
                "Could not find location", "location_not_found"));
        }

        var location = LocationDataResponse.FromLocationData(tryGetLocation);
        await AttachRoster(new[] { location }, token);
        return new DataResponse<LocationDataResponse>(location);
    }

    private async Task AttachRoster(IEnumerable<LocationDataResponse> locations, CancellationToken token)
    {
        var roster = await _locationRoster.GetRoster(token);
        if (roster == null)
            return;
        foreach (var location in locations)
            location.Roster = roster.GetValueOrDefault(location.LocationName);
    }


    public async Task<Result<DataResponse<JobLocationDataResponse[]>>> GetLocationJobData(string jobName,
        CancellationToken token)
    {
        var tryGetJobInternalName = await _cacheSingletonService.GetInternalJobName(jobName, token);

        if (tryGetJobInternalName == null)
            return Result.Fail(new ErrorResponse(404,
                "Could not find job", "job_not_found"));


        var getLocations = await _genericServersContext.JobLocations.Where(job => job.InternalJobName == tryGetJobInternalName)
            .ToListAsync(token);

        return new DataResponse<JobLocationDataResponse[]>(getLocations
            .Select(JobLocationDataResponse.FromJobLocationData).ToArray());
    }

    public async Task<Result<DataResponse<JobLocationDataResponse>>> GetLocationsJobData(string jobName,
        string locationName, CancellationToken token)
    {
        var tryGetJobInternalName = await _cacheSingletonService.GetInternalJobName(jobName, token);

        if (tryGetJobInternalName == null)
            return Result.Fail(new ErrorResponse(404,
                "Could not find job", "job_not_found"));

        if (await _cacheSingletonService.DoesLocationExist(locationName, token) == false)
            return Result.Fail(new ErrorResponse(404,
                "Could not find location", "location_not_found"));

        var tryGetLocation =
            await _genericServersContext.JobLocations.FirstOrDefaultAsync(
                job => job.InternalJobName == tryGetJobInternalName && job.LocationName == locationName, token);
        if (tryGetLocation == null)
        {
            return Result.Fail(new ErrorResponse(404,
                "Could not find location job data", "job_location_not_found"));
        }

        return new DataResponse<JobLocationDataResponse>(JobLocationDataResponse.FromJobLocationData(tryGetLocation));
    }
}