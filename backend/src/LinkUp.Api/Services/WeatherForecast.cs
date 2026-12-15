namespace LinkUp.Api.Services;

public interface IWeatherForecastService
{
    Task<WeatherForecast> GetForecastAsync(DateTimeOffset start, DateTimeOffset end,
        CancellationToken cancellationToken = default);
}

public enum ForecastStatus { Fetched, Cached, Stale, Unavailable }

public sealed record WeatherForecast(
    string Location,
    DateTimeOffset StartTime,
    DateTimeOffset EndTime,
    ForecastStatus Status,
    DateTimeOffset? FetchedAt,
    IReadOnlyList<WeatherHour> Hours);

/// <summary>One elapsed hour ending at EndTime (Madrid local offset). Temperature is sampled at the end.
/// Precipitation, its probability and any precipitation code describe the preceding hour.</summary>
public sealed record WeatherHour(
    DateTimeOffset EndTime,
    double? TemperatureCelsius,
    int PrecipitationProbabilityPercent,
    double PrecipitationMm,
    double? RainMm,
    double? ShowersMm,
    int? WeatherCode);
