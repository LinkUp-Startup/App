using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using LinkUp.Api.Geo;
using LinkUp.Api.Options;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

/// <summary>
/// Where the photo of a place can be seen, from Google. Returns null when Google has no photo for it, and throws
/// <see cref="PhotoSourceException"/> when it can't be had (no key, Google unreachable or refusing). The picture itself
/// is never downloaded or kept by us: Google's terms don't allow storing it, so the app is sent to Google's own link.
/// </summary>
public interface IPhotoSource
{
    Task<PhotoLink?> FindAsync(
        string name, string address, double latitude, double longitude, CancellationToken cancellationToken);
}

/// <summary>A short lived link to the picture on Google's servers, and the author to credit.</summary>
public sealed record PhotoLink(Uri Url, string? Credit);

public sealed class PhotoSourceException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>
/// Google Places API (New), two requests per photo: a text search for "name, address" next to the venue, then the
/// first photo of the place that was found, asked for with <c>skipHttpRedirect</c> so Google answers with the link to
/// the picture instead of the picture. The field mask only names what is used, because Google bills by the fields
/// requested. The key goes in a header and is never logged.
/// </summary>
public sealed class GooglePhotoSource(HttpClient http, IOptions<PlacesOptions> options, ILogger<GooglePhotoSource> logger)
    : IPhotoSource
{
    private const string FieldMask = "places.id,places.location,places.photos";
    private const double SearchRadiusMeters = 300;

    public async Task<PhotoLink?> FindAsync(
        string name, string address, double latitude, double longitude, CancellationToken cancellationToken)
    {
        var settings = options.Value;
        if (string.IsNullOrWhiteSpace(settings.ApiKey))
            throw new PhotoSourceException("No Places API key is configured.");

        using var search = new HttpRequestMessage(HttpMethod.Post, "v1/places:searchText")
        {
            Content = JsonContent.Create(new
            {
                textQuery = $"{name}, {address}",
                maxResultCount = 1,
                locationBias = new
                {
                    circle = new
                    {
                        center = new { latitude, longitude },
                        radius = SearchRadiusMeters,
                    },
                },
            }),
        };
        search.Headers.Add("X-Goog-Api-Key", settings.ApiKey);
        search.Headers.Add("X-Goog-FieldMask", FieldMask);

        using var searched = await SendAsync(search, cancellationToken);
        var found = await searched.Content.ReadFromJsonAsync<SearchResponse>(cancellationToken);
        var place = found?.Places?.FirstOrDefault();
        if (place?.Location is not { } location || place.Photos is not { Count: > 0 }) return null;

        // Another place with a similar name in another street is worse than no photo.
        if (GeoDistance.HaversineKm(latitude, longitude, location.Latitude, location.Longitude) * 1000
            > settings.MaxDistanceMeters)
            return null;

        var photo = place.Photos[0];
        if (string.IsNullOrWhiteSpace(photo.Name)) return null;

        var width = settings.MaxWidthPx.ToString(CultureInfo.InvariantCulture);
        using var media = new HttpRequestMessage(
            HttpMethod.Get, $"v1/{photo.Name}/media?maxWidthPx={width}&skipHttpRedirect=true");
        media.Headers.Add("X-Goog-Api-Key", settings.ApiKey);
        using var linked = await SendAsync(media, cancellationToken);

        var link = await linked.Content.ReadFromJsonAsync<MediaResponse>(cancellationToken);
        if (!Uri.TryCreate(link?.PhotoUri, UriKind.Absolute, out var url) || url.Scheme != Uri.UriSchemeHttps)
            throw new PhotoSourceException("The Places API did not return a link to the picture.");

        return new PhotoLink(url, photo.AuthorAttributions?.FirstOrDefault()?.DisplayName);
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        HttpResponseMessage response;
        try
        {
            response = await http.SendAsync(request, cancellationToken);
        }
        catch (HttpRequestException ex)
        {
            throw new PhotoSourceException("The Places API could not be reached.", ex);
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            throw new PhotoSourceException("The Places API took too long to answer.", ex);
        }

        if (response.IsSuccessStatusCode) return response;

        // The status says what is wrong (key not valid, API not enabled, quota used up); the key is never in the answer.
        using (response)
        {
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            logger.LogWarning("The Places API answered {Status}: {Body}",
                (int)response.StatusCode, body.Length > 300 ? body[..300] : body);
            throw new PhotoSourceException($"The Places API answered {(int)response.StatusCode}.");
        }
    }

    private sealed record SearchResponse([property: JsonPropertyName("places")] List<GooglePlace>? Places);

    private sealed record GooglePlace(
        [property: JsonPropertyName("location")] GoogleLocation? Location,
        [property: JsonPropertyName("photos")] List<GooglePhoto>? Photos);

    private sealed record GoogleLocation(
        [property: JsonPropertyName("latitude")] double Latitude,
        [property: JsonPropertyName("longitude")] double Longitude);

    private sealed record GooglePhoto(
        [property: JsonPropertyName("name")] string? Name,
        [property: JsonPropertyName("authorAttributions")] List<GoogleAuthor>? AuthorAttributions);

    private sealed record GoogleAuthor([property: JsonPropertyName("displayName")] string? DisplayName);

    private sealed record MediaResponse([property: JsonPropertyName("photoUri")] string? PhotoUri);
}
