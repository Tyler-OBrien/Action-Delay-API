using Action_Delay_API_Core.Broker.ColoData;
using Action_Delay_API_Core.Models.API.ColoAPI;
using Action_Delay_API_Core.Models.Database.Postgres;
using Action_Delay_API_Core.Models.Local;
using Action_Delay_API_Core.Models.NATS;
using Action_Delay_API_Core.Models.NATS.Requests;
using Action_Delay_API_Core.Models.NATS.Responses;
using Action_Delay_API_Core.Models.Services;
using Action_Delay_API_Core.Services;
using FluentResults;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;

namespace Action_Delay_API_Core_Tests.Services;

public class ColoDataUpdateServiceTests : IDisposable
{
    private readonly ActionDelayDatabaseContext _context;
    private readonly Mock<IQueue> _queueMock = new();
    private readonly Mock<IColoDataBroker> _coloBrokerMock = new();

    public ColoDataUpdateServiceTests()
    {
        var options = new DbContextOptionsBuilder<ActionDelayDatabaseContext>()
            .UseInMemoryDatabase(databaseName: $"TestColoDb_{Guid.NewGuid()}")
            .Options;
        _context = new ActionDelayDatabaseContext(options);

        _coloBrokerMock.Setup(b => b.GetColoData(It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<ColoApiData>("offline"));
        _coloBrokerMock.Setup(b => b.GetMetalData(It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<MetalAPIData[]>("offline"));

        // The location answers, but never with a colo - the case that used to freeze Enabled.
        _queueMock.Setup(q => q.HTTP(It.IsAny<NATSHttpRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>(), It.IsAny<int>()))
            .ReturnsAsync(Result.Fail<SerializableHttpResponse>("no colo"));
        _queueMock.Setup(q => q.Ping(It.IsAny<NATSPingRequest>(), It.IsAny<Location>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Fail<SerializablePingResponse>("no ping"));
    }

    public void Dispose() => _context.Dispose();

    private ColoDataUpdateService Build(params Location[] roster) =>
        new(new LocalConfig(), NullLogger<ColoDataUpdateService>.Instance, _context, _coloBrokerMock.Object,
            _queueMock.Object, new StaticLocationProvider(roster));

    private LocationData Seed(string name, bool enabled, DateTime lastUpdate)
    {
        var row = new LocationData
        {
            LocationName = name, FriendlyLocationName = name, FriendlyRegionName = "EU", Region = "weur",
            Provider = "Test", PathToCF = "IX", ColoFriendlyLocationName = name, IATA = name,
            Enabled = enabled, LastUpdate = lastUpdate, LastChange = lastUpdate
        };
        _context.LocationData.Add(row);
        _context.SaveChanges();
        return row;
    }

    [Fact]
    public async Task Run_EnabledInRoster_FailedColoLookup_StillMarksEnabled_ButLeavesLastUpdate()
    {
        var lastUpdate = new DateTime(2025, 12, 24, 16, 0, 0, DateTimeKind.Utc);
        Seed("EZE", enabled: false, lastUpdate);

        await Build(new Location { Name = "EZE" }).Run();

        var row = await _context.LocationData.AsNoTracking().SingleAsync(l => l.LocationName == "EZE");
        Assert.True(row.Enabled);
        Assert.Equal(lastUpdate, row.LastUpdate);
    }

    [Fact]
    public async Task Run_DisabledInRoster_MarksDisabled()
    {
        Seed("LAX", enabled: true, DateTime.UtcNow);

        await Build(new Location { Name = "LAX", Disabled = true }).Run();

        var row = await _context.LocationData.AsNoTracking().SingleAsync(l => l.LocationName == "LAX");
        Assert.False(row.Enabled);
    }

    [Fact]
    public async Task Run_NewDataCenterWithoutARegion_IsSaved()
    {
        _coloBrokerMock.Setup(b => b.GetColoData(It.IsAny<CancellationToken>()))
            .ReturnsAsync(Result.Ok(new ColoApiData { Results = [new Colo { Id = 9001, Iata = "NEW" }, new Colo { Id = 9002, Iata = "ODD", CfRegionLb = "unknown" }] }));

        await Build().Run();

        Assert.Equal(["", ""], await _context.ColoData.AsNoTracking().Select(colo => colo.FriendlyRegionName).ToListAsync());
    }

    [Fact]
    public async Task Run_DataCentersThatCannotBeSaved_DoNotStopTheLocations()
    {
        Seed("EZE", enabled: false, DateTime.UtcNow);
        _coloBrokerMock.Setup(b => b.GetColoData(It.IsAny<CancellationToken>()))
            .ReturnsAsync(() =>
            {
                _context.ColoData.Add(new ColoData { ColoId = 1 }); // no code and no name, so every save fails
                return Result.Ok(new ColoApiData { Results = [] });
            });

        await Build(new Location { Name = "EZE" }).Run();

        Assert.True((await _context.LocationData.AsNoTracking().SingleAsync()).Enabled);
    }
}
