using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using LinkUp.Api.Options;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

/// <summary>The walking route between two points. Throws <see cref="RouteSourceException"/> when it can't be had.</summary>
public interface IRouteSource
{
    Task<FetchedLeg> FetchAsync(
        (double Latitude, double Longitude) from, (double Latitude, double Longitude) to,
        CancellationToken cancellationToken);
}

public sealed record FetchedLeg(int DistanceMeters, int DurationSeconds, string EncodedPolyline);

/// <summary>The route could not be looked up: no key, Google unreachable or refusing, or a nonsense answer.</summary>
public sealed class RouteSourceException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// The Google Routes API (routes.googleapis.com), asked for one walking route at a time with a field mask that
/// only names the three things we use, because Google bills by the fields requested.
/// </summary>
public sealed class GoogleRouteSource(HttpClient http, IOptions<RoutesOptions> options, ILogger<GoogleRouteSource> logger)
    : IRouteSource
{
    private const string FieldMask = "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline";

    public async Task<FetchedLeg> FetchAsync(
        (double Latitude, double Longitude) from, (double Latitude, double Longitude) to,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(options.Value.ApiKey))
            throw new RouteSourceException("No Routes API key is configured.");

        using var request = new HttpRequestMessage(HttpMethod.Post, "directions/v2:computeRoutes")
        {
            Content = JsonContent.Create(new
            {
                origin = Waypoint(from),
                destination = Waypoint(to),
                travelMode = "WALK",
                units = "METRIC",
            }),
        };
        request.Headers.Add("X-Goog-Api-Key", options.Value.ApiKey);
        request.Headers.Add("X-Goog-FieldMask", FieldMask);

        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            throw new RouteSourceException("The Routes API could not be reached.", ex);
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            throw new RouteSourceException("The Routes API took too long to answer.", ex);
        }

        using (response)
        {
            if (!response.IsSuccessStatusCode)
            {
                // The status says what is wrong (key not valid, quota used up); the key is never in the answer.
                var body = await response.Content.ReadAsStringAsync(cancellationToken);
                logger.LogWarning("The Routes API answered {Status}: {Body}",
                    (int)response.StatusCode, body.Length > 300 ? body[..300] : body);
                throw new RouteSourceException($"The Routes API answered {(int)response.StatusCode}.");
            }

            var parsed = await response.Content.ReadFromJsonAsync<RoutesResponse>(cancellationToken);
            var route = parsed?.Routes?.FirstOrDefault()
                ?? throw new RouteSourceException("The Routes API found no walking route.");
            if (route.DistanceMeters is not { } distance || distance < 0
                || !TryParseSeconds(route.Duration, out var seconds)
                || route.Polyline?.EncodedPolyline is not { Length: > 0 } polyline)
                throw new RouteSourceException("The Routes API returned an incomplete route.");

            return new FetchedLeg(distance, seconds, polyline);
        }
    }

    private static object Waypoint((double Latitude, double Longitude) point) =>
        new { location = new { latLng = new { latitude = point.Latitude, longitude = point.Longitude } } };

    // Google writes durations as seconds with an s: "412s" or "412.5s".
    private static bool TryParseSeconds(string? duration, out int seconds)
    {
        seconds = 0;
        if (duration is not { Length: > 1 } || duration[^1] != 's'
            || !double.TryParse(duration[..^1], NumberStyles.Float, CultureInfo.InvariantCulture, out var value)
            || value < 0 || value > int.MaxValue)
            return false;
        seconds = (int)Math.Round(value);
        return true;
    }

    private sealed record RoutesResponse([property: JsonPropertyName("routes")] List<GoogleRoute>? Routes);

    private sealed record GoogleRoute(
        [property: JsonPropertyName("distanceMeters")] int? DistanceMeters,
        [property: JsonPropertyName("duration")] string? Duration,
        [property: JsonPropertyName("polyline")] GooglePolyline? Polyline);

    private sealed record GooglePolyline([property: JsonPropertyName("encodedPolyline")] string? EncodedPolyline);
}
