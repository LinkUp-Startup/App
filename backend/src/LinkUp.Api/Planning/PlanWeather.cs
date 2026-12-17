using LinkUp.Api.Dtos;
using LinkUp.Api.Services;

namespace LinkUp.Api.Planning;

/// <summary>One display snapshot per final itinerary, including the time between stops.</summary>
public static class PlanWeather
{
    public const int MaxLength = 120;

    public static PlanDto Apply(PlanDto plan, WeatherForecast forecast) =>
        plan with { WeatherSummary = Summary(plan.Items, forecast) };

    private static string? Summary(IReadOnlyList<PlanItemDto> items, WeatherForecast forecast)
    {
        if (items.Count == 0 || forecast.Status == ForecastStatus.Unavailable) return null;
        var start = items.Min(i => i.StartTime);
        var end = items.Max(i => i.EndTime);
        if (start < forecast.StartTime || end > forecast.EndTime || start >= end) return null;

        // #343 labels each elapsed hour by its end. Check coverage in UTC, including partial hours
        // and both local occurrences of an hour when Madrid clocks go back.
        var hours = forecast.Hours.Where(h => h.EndTime > start && h.EndTime.AddHours(-1) < end).ToArray();
        var first = start.UtcTicks / TimeSpan.TicksPerHour + 1;
        var last = (end.UtcTicks - 1) / TimeSpan.TicksPerHour + 1;
        if (hours.Length != last - first + 1) return null;
        for (var i = 0; i < hours.Length; i++)
        {
            var hour = hours[i];
            if (hour.EndTime.UtcTicks != (first + i) * TimeSpan.TicksPerHour ||
                !double.IsFinite(hour.PrecipitationMm) || hour.PrecipitationMm < 0)
                return null;
        }

        var label = forecast.Status == ForecastStatus.Stale ? "Forecast (may be outdated)" : "Forecast at planning";
        var average = hours.Average(h => h.TemperatureCelsius);
        var temperature = average is double value && double.IsFinite(value)
            ? FormattableString.Invariant($" · {Math.Round(value, MidpointRounding.AwayFromZero):0}°C")
            : "";
        return $"{label}{temperature} · {Conditions(hours)}";
    }

    private static string Conditions(WeatherHour[] hours)
    {
        var snow = hours.Any(IsSnow);
        var rain = hours.Any(h => !OutdoorAvailability.IsDry(h) &&
            (!IsSnow(h) || h.RainMm > 0 || h.ShowersMm > 0));
        if (snow && rain) return "Rain and snow expected";
        if (snow) return "Snow expected";
        if (hours.Any(h => h.WeatherCode is 95 or 96 or 99)) return "Rain and thunderstorms expected";
        if (rain) return "Rain expected";
        return hours.Max(h => h.WeatherCode) switch
        {
            0 => "Clear",
            1 => "Mainly clear",
            2 => "Partly cloudy",
            3 => "Overcast",
            45 or 48 => "Foggy",
            _ => "Dry"
        };
    }

    private static bool IsSnow(WeatherHour hour) => hour.WeatherCode is 71 or 73 or 75 or 77 or 85 or 86;
}
