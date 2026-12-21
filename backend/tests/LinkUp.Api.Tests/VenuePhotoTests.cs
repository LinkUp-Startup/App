using System.Net;
using System.Text;
using System.Text.Json;
using LinkUp.Api.Options;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;

namespace LinkUp.Api.Tests;

// Venue photos (#411), against a real PostgreSQL (for the venues) with a fake Google and clock.
public sealed class VenuePhotoTests : IDisposable
{
    private static readonly DateTimeOffset Start = DateTimeOffset.UtcNow;
    private static readonly Uri Picture = new("https://lh3.googleusercontent.com/places/abc=s800");

    private readonly AuthApiFactory _database = new();
    private readonly FakePhotoSource _source = new();
    private readonly Clock _clock = new(Start);

    public void Dispose() => _database.Dispose();

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = now;

        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class FakePhotoSource : IPhotoSource
    {
        public int Calls;
        public PhotoLink? Link = new(Picture, "Ann Photographer");
        public Exception? Failure;
        public List<string> Asked { get; } = [];

        public Task<PhotoLink?> FindAsync(
            string name, string address, double latitude, double longitude, CancellationToken cancellationToken)
        {
            Interlocked.Increment(ref Calls);
            lock (Asked) Asked.Add($"{name}|{address}");
            return Failure is null ? Task.FromResult(Link) : Task.FromException<PhotoLink?>(Failure);
        }
    }

    private WebApplicationFactory<Program> StartApi(string? apiKey = "test-key", params (string Key, string Value)[] settings) =>
        _database.WithWebHostBuilder(builder =>
        {
            if (apiKey is not null) builder.UseSetting("Places:ApiKey", apiKey);
            foreach (var (key, value) in settings) builder.UseSetting(key, value);
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IPhotoSource>();
                services.AddSingleton<IPhotoSource>(_source);
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(_clock);
            });
        });

    // The endpoint answers with a redirect, so the test client must not follow it.
    private static HttpClient Client(WebApplicationFactory<Program> api) =>
        api.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

    private async Task<int[]> VenuesAsync(int count) =>
        await _database.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).Take(count).ToArrayAsync());

    [Fact]
    public async Task A_request_looks_the_venue_up_and_redirects_to_the_picture_with_its_credit()
    {
        var venue = (await VenuesAsync(1))[0];
        using var api = StartApi();

        var response = await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.Found, response.StatusCode);
        Assert.Equal(Picture, response.Headers.Location);
        Assert.Equal("Ann%20Photographer", response.Headers.GetValues("X-Photo-Credit").Single());
        Assert.Equal("public, max-age=3600", response.Headers.CacheControl?.ToString());
        Assert.Equal(1, _source.Calls);
    }

    [Fact]
    public async Task The_cache_time_of_the_redirect_can_be_set()
    {
        var venue = (await VenuesAsync(1))[0];
        using var api = StartApi(settings: ("Places:RedirectCacheMinutes", "5"));

        var response = await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal("public, max-age=300", response.Headers.CacheControl?.ToString());
    }

    [Fact]
    public async Task A_photo_without_an_author_has_no_credit_header()
    {
        var venue = (await VenuesAsync(1))[0];
        _source.Link = new PhotoLink(Picture, null);
        using var api = StartApi();

        var response = await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.Found, response.StatusCode);
        Assert.False(response.Headers.Contains("X-Photo-Credit"));
    }

    [Fact]
    public async Task The_venue_is_asked_for_by_its_name_and_address()
    {
        var venue = (await VenuesAsync(1))[0];
        var (name, address) = await _database.WithDbAsync(async db =>
        {
            var v = await db.Venues.SingleAsync(x => x.Id == venue);
            return (v.Name, v.Address);
        });
        using var api = StartApi();

        await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal($"{name}|{address}", Assert.Single(_source.Asked));
    }

    [Fact]
    public async Task Nothing_is_kept_so_every_request_is_a_lookup()
    {
        var venue = (await VenuesAsync(1))[0];
        using var api = StartApi();
        var client = Client(api);

        await client.GetAsync($"/api/venues/{venue}/photo");
        await client.GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task A_venue_without_a_photo_is_a_404_and_is_not_looked_up_again_for_a_while()
    {
        var venue = (await VenuesAsync(1))[0];
        _source.Link = null;
        using var api = StartApi();
        var client = Client(api);

        var first = await client.GetAsync($"/api/venues/{venue}/photo");
        var second = await client.GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.NotFound, first.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, second.StatusCode);
        Assert.Equal(1, _source.Calls);
    }

    [Fact]
    public async Task A_venue_without_a_photo_is_looked_up_again_after_a_day_and_may_get_one()
    {
        var venue = (await VenuesAsync(1))[0];
        _source.Link = null;
        using var api = StartApi();
        var client = Client(api);
        await client.GetAsync($"/api/venues/{venue}/photo");

        _clock.Now = Start.AddHours(25);
        _source.Link = new PhotoLink(Picture, null);
        var response = await client.GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.Found, response.StatusCode);
        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task Without_a_key_every_venue_is_a_404_and_Google_is_not_asked()
    {
        var venue = (await VenuesAsync(1))[0];
        using var api = StartApi(apiKey: null);

        var response = await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task A_venue_that_does_not_exist_is_a_404()
    {
        using var api = StartApi();

        var response = await Client(api).GetAsync("/api/venues/999999/photo");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task When_Google_cannot_be_reached_it_is_a_503_and_the_next_request_tries_again()
    {
        var venue = (await VenuesAsync(1))[0];
        _source.Failure = new PhotoSourceException("The Places API could not be reached.");
        using var api = StartApi();
        var client = Client(api);

        var failed = await client.GetAsync($"/api/venues/{venue}/photo");
        _source.Failure = null;
        var retried = await client.GetAsync($"/api/venues/{venue}/photo");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, failed.StatusCode);
        Assert.Equal(HttpStatusCode.Found, retried.StatusCode);
        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task The_daily_limit_of_lookups_stops_further_lookups_until_the_next_day()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi(settings: ("Places:MaxLookupsPerDay", "2"));
        var client = Client(api);

        var statuses = new List<HttpStatusCode>();
        foreach (var venue in venues) statuses.Add((await client.GetAsync($"/api/venues/{venue}/photo")).StatusCode);

        Assert.Equal([HttpStatusCode.Found, HttpStatusCode.Found, HttpStatusCode.ServiceUnavailable], statuses);
        Assert.Equal(2, _source.Calls);

        _clock.Now = Start.AddDays(1);
        Assert.Equal(HttpStatusCode.Found, (await client.GetAsync($"/api/venues/{venues[2]}/photo")).StatusCode);
    }

    [Fact]
    public async Task Anyone_may_ask_for_a_photo_without_logging_in()
    {
        var venue = (await VenuesAsync(1))[0];
        using var api = StartApi();

        var response = await Client(api).GetAsync($"/api/venues/{venue}/photo");

        Assert.Null(response.Headers.WwwAuthenticate.FirstOrDefault());
        Assert.Equal(HttpStatusCode.Found, response.StatusCode);
    }
}

/// <summary>What the Google source sends and how it reads the answers, with a fake Google.</summary>
public sealed class GooglePhotoSourceTests
{
    private const string PhotoUri = "https://lh3.googleusercontent.com/places/abc=s800";

    private sealed class FakeGoogle(Func<HttpRequestMessage, HttpResponseMessage> answer) : HttpMessageHandler
    {
        public List<(HttpMethod Method, Uri Uri, Dictionary<string, string> Headers, string Body)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add((request.Method, request.RequestUri!,
                request.Headers.ToDictionary(h => h.Key, h => string.Join(",", h.Value)),
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken)));
            return answer(request);
        }
    }

    private const double Lat = 41.6176, Lon = 0.62;

    private static HttpResponseMessage Json(string json) =>
        new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static HttpResponseMessage Media(string uri = PhotoUri) =>
        Json("{\"name\":\"places/p1/photos/abc/media\",\"photoUri\":\"" + uri + "\"}");

    private static string Place(double lat = Lat, double lon = Lon, bool photos = true) =>
        "{\"places\":[{\"id\":\"p1\",\"location\":{\"latitude\":" + lat.ToString(System.Globalization.CultureInfo.InvariantCulture)
        + ",\"longitude\":" + lon.ToString(System.Globalization.CultureInfo.InvariantCulture) + "}"
        + (photos ? ",\"photos\":[{\"name\":\"places/p1/photos/abc\",\"authorAttributions\":[{\"displayName\":\"Bea\"}]},{\"name\":\"places/p1/photos/second\"}]" : "")
        + "}]}";

    private static (GooglePhotoSource Source, FakeGoogle Google) Create(
        Func<HttpRequestMessage, HttpResponseMessage> answer, string? key = "secret-key")
    {
        var google = new FakeGoogle(answer);
        var http = new HttpClient(google) { BaseAddress = new Uri("https://places.googleapis.com/") };
        var options = Microsoft.Extensions.Options.Options.Create(new PlacesOptions { ApiKey = key });
        return (new GooglePhotoSource(http, options, NullLogger<GooglePhotoSource>.Instance), google);
    }

    private static HttpResponseMessage Route(HttpRequestMessage request, string search, HttpResponseMessage media) =>
        request.Method == HttpMethod.Post ? Json(search) : media;

    [Fact]
    public async Task Searches_for_the_name_and_address_next_to_the_venue_then_asks_for_the_link_to_the_first_photo()
    {
        var (source, google) = Create(r => Route(r, Place(), Media()));

        var link = await source.FindAsync("Bar Tapas", "Carrer Major 1, Lleida", Lat, Lon, CancellationToken.None);

        Assert.NotNull(link);
        Assert.Equal(new Uri(PhotoUri), link.Url);
        Assert.Equal("Bea", link.Credit);
        Assert.Equal(2, google.Requests.Count);
        var search = google.Requests[0];
        Assert.Equal("https://places.googleapis.com/v1/places:searchText", search.Uri.ToString());
        using var body = JsonDocument.Parse(search.Body);
        Assert.Equal("Bar Tapas, Carrer Major 1, Lleida", body.RootElement.GetProperty("textQuery").GetString());
        Assert.Equal(1, body.RootElement.GetProperty("maxResultCount").GetInt32());
        Assert.Equal(Lat, body.RootElement.GetProperty("locationBias").GetProperty("circle").GetProperty("center").GetProperty("latitude").GetDouble());
        Assert.Equal("places.id,places.location,places.photos", search.Headers["X-Goog-FieldMask"]);
        var media = google.Requests[1];
        Assert.Equal(HttpMethod.Get, media.Method);
        Assert.Equal(
            "https://places.googleapis.com/v1/places/p1/photos/abc/media?maxWidthPx=800&skipHttpRedirect=true",
            media.Uri.ToString());
    }

    [Fact]
    public async Task The_key_goes_in_a_header_and_never_in_an_address()
    {
        var (source, google) = Create(r => Route(r, Place(), Media()));

        await source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None);

        Assert.All(google.Requests, r =>
        {
            Assert.Equal("secret-key", r.Headers["X-Goog-Api-Key"]);
            Assert.DoesNotContain("secret-key", r.Uri.ToString());
        });
    }

    [Fact]
    public async Task A_place_with_no_photos_gives_no_photo_and_does_not_ask_for_a_link()
    {
        var (source, google) = Create(r => Route(r, Place(photos: false), Media()));

        Assert.Null(await source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));
        Assert.Single(google.Requests);
    }

    [Fact]
    public async Task No_place_found_gives_no_photo()
    {
        var (source, _) = Create(r => Route(r, "{}", Media()));

        Assert.Null(await source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));
    }

    [Fact]
    public async Task A_place_far_from_the_venue_is_taken_for_another_place_and_gives_no_photo()
    {
        // About 1.1 km north of the venue.
        var (source, google) = Create(r => Route(r, Place(lat: Lat + 0.01), Media()));

        Assert.Null(await source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));
        Assert.Single(google.Requests);
    }

    [Theory]
    [InlineData("http://lh3.googleusercontent.com/a")]
    [InlineData("not a link")]
    [InlineData("")]
    public async Task A_link_that_is_missing_or_not_https_is_an_error(string uri)
    {
        var (source, _) = Create(r => Route(r, Place(), Media(uri)));

        await Assert.ThrowsAsync<PhotoSourceException>(
            () => source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));
    }

    [Fact]
    public async Task A_refusal_from_Google_is_an_error_that_does_not_contain_the_key()
    {
        var (source, _) = Create(_ => new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = new StringContent("API not enabled") });

        var ex = await Assert.ThrowsAsync<PhotoSourceException>(
            () => source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));

        Assert.Equal("The Places API answered 403.", ex.Message);
        Assert.DoesNotContain("secret-key", ex.Message);
    }

    [Fact]
    public async Task Without_a_key_nothing_is_sent()
    {
        var (source, google) = Create(r => Route(r, Place(), Media()), key: null);

        await Assert.ThrowsAsync<PhotoSourceException>(
            () => source.FindAsync("Bar", "Street", Lat, Lon, CancellationToken.None));
        Assert.Empty(google.Requests);
    }
}
