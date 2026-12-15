using LinkUp.Api.Data.Entities;
using LinkUp.Api.Services;

namespace LinkUp.Api.Planning;

/// <summary>Contiguous dry parts of one request. A null restriction means the whole window is
/// usable or every candidate can host guests indoors. An empty set allows indoor visits only.</summary>
public sealed class OutdoorAvailability
{
    public sealed record Interval(DateTimeOffset Start, DateTimeOffset End);
    public IReadOnlyList<Interval> Windows { get; }
    private OutdoorAvailability(List<Interval> windows) => Windows = windows.AsReadOnly();

    public static bool NeedsDryWeather(Venue venue) =>
        venue.Setting is not (VenueSetting.Indoor or VenueSetting.IndoorAndOutdoor);

    public static async Task<OutdoorAvailability?> ForAsync(IWeatherForecastService weather,
        IEnumerable<Venue> candidates, DateTimeOffset start, DateTimeOffset end, CancellationToken token)
    {
        if (!candidates.Any(NeedsDryWeather)) return null;
        var forecast = await weather.GetForecastAsync(start, end, token);
        return FromForecast(forecast);
    }

    internal static OutdoorAvailability? FromForecast(WeatherForecast forecast)
    {
        var start = forecast.StartTime;
        var end = forecast.EndTime;
        if (forecast.Status is not (ForecastStatus.Fetched or ForecastStatus.Cached))
            return new OutdoorAvailability([]);

        // #343 timestamps precipitation at the end of each elapsed hour. Compare instants,
        // including both occurrences of a repeated local hour. Gaps never become dry time.
        var windows = new List<Interval>();
        foreach (var hour in forecast.Hours)
        {
            if (!IsDry(hour)) continue;
            var from = hour.EndTime.AddHours(-1);
            if (from < start) from = start;
            var to = hour.EndTime > end ? end : hour.EndTime;
            if (from >= to) continue;
            if (windows.Count > 0 && windows[^1].End == from)
                windows[^1] = windows[^1] with { End = to };
            else
                windows.Add(new Interval(from, to));
        }

        if (windows.Count == 1 && windows[0].Start == start && windows[0].End == end) return null;
        return new OutdoorAvailability(windows);
    }

    // Amounts include showers and traces rounded to zero can still have a wet WMO code.
    // A chance alone is not a forecast amount. Never accept a missing/invalid total as zero.
    internal static bool IsDry(WeatherHour hour) =>
        hour.PrecipitationMm == 0 && hour.RainMm is null or 0 && hour.ShowersMm is null or 0 &&
        hour.PrecipitationProbabilityPercent is >= 0 and < 100 &&
        hour.WeatherCode is not (>= 51 and <= 67 or >= 80 and <= 82 or 95 or 96 or 99);

    public bool Allows(Venue venue, DateTimeOffset start, DateTimeOffset end) =>
        !NeedsDryWeather(venue) || Windows.Any(w => w.Start <= start && end <= w.End);

    // Used before a schedule exists and by the local planner to place a stop in a dry opening slot.
    public (DateTimeOffset Start, DateTimeOffset End)? DrySlot(Venue venue, DateTimeOffset start, DateTimeOffset end)
    {
        foreach (var window in Windows)
        {
            var from = start > window.Start ? start : window.Start;
            var to = end < window.End ? end : window.End;
            if (from < to && PlanValidator.FitToOpeningHours(venue, from, to) is { } slot &&
                slot.Start >= from && slot.End <= to)
                return slot;
        }
        return null;
    }
}
