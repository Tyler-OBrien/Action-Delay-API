using System.Text.Json;

namespace Action_Delay_Api_HealthChecks.Roster
{
    public class RosterStateRepository
    {
        private static readonly JsonSerializerOptions SerializerOptions = new()
        {
            WriteIndented = true,
            PropertyNameCaseInsensitive = true
        };

        private readonly ILogger<RosterStateRepository> _logger;
        private readonly RosterOptions _options;

        public RosterStateRepository(RosterOptions options, ILogger<RosterStateRepository> logger)
        {
            _options = options;
            _logger = logger;
        }

        public string Path => _options.ResolvedStatePath;

        /// <summary>Null when there is no usable snapshot, which means a cold start.</summary>
        public RosterState? Load()
        {
            try
            {
                if (File.Exists(Path) == false)
                    return null;

                var state = JsonSerializer.Deserialize<RosterState>(File.ReadAllText(Path), SerializerOptions);
                if (state is null)
                    return null;

                var age = DateTime.UtcNow - state.SavedAtUtc;
                if (age > TimeSpan.FromMinutes(_options.StateMaxAgeMinutes))
                {
                    _logger.LogWarning(
                        $"Roster state at {Path} is {age.TotalMinutes:F0}m old (max {_options.StateMaxAgeMinutes}m), starting cold");
                    return null;
                }

                _logger.LogInformation(
                    $"Restored roster state for {state.Locations.Count} location(s) from {Path} ({age.TotalMinutes:F0}m old)");
                return state;
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, $"Failed to read roster state from {Path}, starting cold");
                return null;
            }
        }

        public void Save(RosterState state)
        {
            try
            {
                var directory = System.IO.Path.GetDirectoryName(Path);
                if (string.IsNullOrWhiteSpace(directory) == false)
                    Directory.CreateDirectory(directory);

                // Temp + move so a crash mid-write can't leave a half-parsed snapshot behind.
                var temporary = Path + ".tmp";
                File.WriteAllText(temporary, JsonSerializer.Serialize(state, SerializerOptions));
                File.Move(temporary, Path, overwrite: true);
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, $"Failed to persist roster state to {Path}");
            }
        }
    }
}
