using System.Text.Json.Serialization;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Options;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

public sealed class OpenMeteoClient(HttpClient http, IOptions<WeatherOptions> options)
{
    private const string Variables = "temperature_2m,precipitation_probability,precipitation,rain,showers,weather_code";

    // Open-Meteo uses a fixed timezone offset across a response. Query UTC boundaries and convert
    // each Unix timestamp separately so both occurrences of a repeated Madrid hour remain distinct.
    public async Task<IReadOnlyList<WeatherHour>> FetchAsync(DateTimeOffset firstEnd, DateTimeOffset lastEnd,
        CancellationToken cancellationToken)
    {
        var settings = options.Value;
        var url = FormattableString.Invariant(
            $"forecast?latitude={settings.Latitude}&longitude={settings.Longitude}&timezone=GMT&timeformat=unixtime&hourly={Variables}&start_hour={firstEnd.UtcDateTime:yyyy-MM-ddTHH:mm}&end_hour={lastEnd.UtcDateTime:yyyy-MM-ddTHH:mm}");
        Response? response;
        try
        {
            response = await http.GetFromJsonAsync<Response>(url, cancellationToken);
        }
        catch (InvalidOperationException ex) when (ex.InnerException is ArgumentException)
        {
            // HttpClient wraps an unsupported response charset before JSON parsing starts.
            throw new InvalidDataException("Invalid forecast response encoding.", ex);
        }
        var count = (int)(lastEnd - firstEnd).TotalHours + 1;
        if (response?.Hourly is not { } data || data.Time?.Length != count ||
            data.Probability?.Length != count || data.Precipitation?.Length != count)
            throw new InvalidDataException("Incomplete hourly forecast.");

        var hours = new WeatherHour[count];
        for (var i = 0; i < count; i++)
        {
            var end = firstEnd.AddHours(i);
            var rain = data.Rain?.ElementAtOrDefault(i);
            var showers = data.Showers?.ElementAtOrDefault(i);
            var temperature = data.Temperature?.ElementAtOrDefault(i);
            var code = data.Code?.ElementAtOrDefault(i);
            if (data.Time[i] != end.ToUnixTimeSeconds())
                throw new InvalidDataException("Unexpected forecast timestamp.");
            if (data.Probability[i] is not int probability || probability is < 0 or > 100 ||
                data.Precipitation[i] is not double amount || InvalidAmount(amount))
                throw new InvalidDataException("Missing or invalid precipitation forecast.");
            if (InvalidAmount(rain) || InvalidAmount(showers) ||
                temperature is double t && !double.IsFinite(t) || code is < 0 or > 99)
                throw new InvalidDataException("Invalid hourly weather value.");

            hours[i] = new WeatherHour(TimeZoneInfo.ConvertTime(end, VenueQueries.VenueTimeZone),
                temperature, probability, amount, rain, showers, code);
        }
        return Array.AsReadOnly(hours);
    }

    private static bool InvalidAmount(double? value) =>
        value is double mm && (!double.IsFinite(mm) || mm < 0);

    private sealed record Response(Hourly? Hourly);

    private sealed record Hourly(
        long?[]? Time,
        [property: JsonPropertyName("temperature_2m")] double?[]? Temperature,
        [property: JsonPropertyName("precipitation_probability")] int?[]? Probability,
        double?[]? Precipitation,
        double?[]? Rain,
        double?[]? Showers,
        [property: JsonPropertyName("weather_code")] int?[]? Code);
}
