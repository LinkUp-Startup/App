using System.ComponentModel.DataAnnotations;

namespace LinkUp.Api.Options;

public sealed class WeatherOptions
{
    public const string SectionName = "Weather";

    [Required]
    public Uri BaseUrl { get; init; } = new("https://api.open-meteo.com/v1/");

    // Same Lleida centre as the app's default starting point.
    [Range(-90, 90)]
    public double Latitude { get; init; } = 41.6164;

    [Range(-180, 180)]
    public double Longitude { get; init; } = 0.6236;

    [Range(1, 60)]
    public int TimeoutSeconds { get; init; } = 5;

    [Range(1, 1440)]
    public int RefreshMinutes { get; init; } = 30;

    [Range(1, 1440)]
    public int MaxAgeMinutes { get; init; } = 120;
}
