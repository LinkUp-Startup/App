using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Tests;

// Walking routes between stops (#380), against a real PostgreSQL with a fake Google and clock.
public sealed class RoutesEndpointTests : IDisposable
{
    // The real time, because the access tokens the API hands out are checked against it. A fixed date would make
    // every token expired as soon as the real clock passes it.
    private static readonly DateTimeOffset Start = DateTimeOffset.UtcNow;

    private readonly AuthApiFactory _database = new();
    private readonly FakeRouteSource _source = new();
    private readonly Clock _clock = new(Start);

    public void Dispose() => _database.Dispose();

    private WebApplicationFactory<Program> StartApi(string? apiKey = "test-key", params (string Key, string Value)[] settings) =>
        _database.WithWebHostBuilder(builder =>
        {
            if (apiKey is not null) builder.UseSetting("Routes:ApiKey", apiKey);
            foreach (var (key, value) in settings) builder.UseSetting(key, value);
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IRouteSource>();
                services.AddSingleton<IRouteSource>(_source);
                services.RemoveAll<TimeProvider>();
                services.AddSingleton<TimeProvider>(_clock);
            });
        });

    private static async Task<HttpClient> SignedInAsync(WebApplicationFactory<Program> api)
    {
        var client = api.CreateClient();
        var response = await client.PostAsJsonAsync("/api/auth/register",
            new { email = $"{Guid.NewGuid():N}@example.com", password = "correct-horse-battery", displayName = "Ann" });
        response.EnsureSuccessStatusCode();
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        client.DefaultRequestHeaders.Authorization =
            new AuthenticationHeaderValue("Bearer", body.RootElement.GetProperty("accessToken").GetString());
        return client;
    }

    private async Task<int[]> VenuesAsync(int count) =>
        await _database.WithDbAsync(db => db.Venues.OrderBy(v => v.Id).Select(v => v.Id).Take(count).ToArrayAsync());

    private static Task<HttpResponseMessage> WalkAsync(HttpClient client, params int[] venueIds) =>
        client.PostAsJsonAsync("/api/routes/walking", new { venueIds });

    private static Task<HttpResponseMessage> WalkFromAsync(
        HttpClient client, double latitude, double longitude, params int[] venueIds) =>
        client.PostAsJsonAsync("/api/routes/walking", new { venueIds, origin = new { latitude, longitude } });

    /// <summary>A spot about 200 metres from the venue.</summary>
    private async Task<(double Latitude, double Longitude)> NearAsync(int venueId) =>
        await _database.WithDbAsync(async db =>
        {
            var venue = await db.Venues.SingleAsync(v => v.Id == venueId);
            return (venue.Latitude + 0.0018, venue.Longitude);
        });

    private static async Task<WalkingRouteResponse> LegsAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<WalkingRouteResponse>())!;
    }

    [Fact]
    public async Task Returns_one_walking_leg_for_each_pair_of_stops()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var route = await LegsAsync(await WalkAsync(client, venues));

        Assert.Equal(2, route.Legs.Count);
        Assert.Equal((venues[0], venues[1]), (route.Legs[0].FromVenueId, route.Legs[0].ToVenueId));
        Assert.Equal((venues[1], venues[2]), (route.Legs[1].FromVenueId, route.Legs[1].ToVenueId));
        Assert.All(route.Legs, leg =>
        {
            Assert.Equal(FakeRouteSource.Meters, leg.DistanceMeters);
            Assert.Equal(FakeRouteSource.Seconds, leg.DurationSeconds);
            Assert.Equal(FakeRouteSource.Polyline, leg.EncodedPolyline);
        });
        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task Keeps_a_route_so_the_same_plan_does_not_cost_another_lookup()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var first = await LegsAsync(await WalkAsync(client, venues));
        var second = await LegsAsync(await WalkAsync(client, venues));

        Assert.Equal(first.Legs, second.Legs);
        Assert.Equal(2, _source.Calls);
        Assert.Equal(2, await _database.WithDbAsync(db => db.WalkingLegs.CountAsync()));
    }

    [Fact]
    public async Task A_stored_route_survives_a_restart_and_is_shared_by_other_accounts()
    {
        var venues = await VenuesAsync(2);
        using (var firstRun = StartApi())
            await LegsAsync(await WalkAsync(await SignedInAsync(firstRun), venues));

        using var secondRun = StartApi();
        var route = await LegsAsync(await WalkAsync(await SignedInAsync(secondRun), venues));

        Assert.Single(route.Legs);
        Assert.Equal(1, _source.Calls);
    }

    [Fact]
    public async Task Only_looks_up_the_pairs_it_has_not_seen_before()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi();
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues[0], venues[1]));

        await LegsAsync(await WalkAsync(client, venues));

        Assert.Equal(2, _source.Calls); // A to B once, then only B to C
    }

    [Fact]
    public async Task Walks_each_direction_separately()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        await LegsAsync(await WalkAsync(client, venues[0], venues[1]));
        await LegsAsync(await WalkAsync(client, venues[1], venues[0]));

        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task Looks_a_route_up_again_after_the_refresh_period()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi(settings: ("Routes:RefreshAfterDays", "30"));
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues));

        _clock.Advance(TimeSpan.FromDays(29));
        await LegsAsync(await WalkAsync(client, venues));
        Assert.Equal(1, _source.Calls);

        _clock.Advance(TimeSpan.FromDays(2));
        await LegsAsync(await WalkAsync(client, venues));
        Assert.Equal(2, _source.Calls);
        Assert.Equal(1, await _database.WithDbAsync(db => db.WalkingLegs.CountAsync()));
    }

    [Fact]
    public async Task Looks_a_route_up_again_when_a_venue_has_moved()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues));

        await _database.WithDbAsync(async db =>
        {
            var venue = await db.Venues.SingleAsync(v => v.Id == venues[1]);
            venue.Latitude += 0.001;
            return await db.SaveChangesAsync();
        });
        await LegsAsync(await WalkAsync(client, venues));

        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task Stops_asking_google_once_the_daily_limit_is_used_up()
    {
        var venues = await VenuesAsync(4);
        using var api = StartApi(settings: ("Routes:MaxGoogleCallsPerDay", "2"));
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues[0], venues[1], venues[2]));

        var blocked = await WalkAsync(client, venues[1], venues[2], venues[3]);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, blocked.StatusCode);
        Assert.Equal(2, _source.Calls);
        Assert.Contains("daily limit", await blocked.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Stored_routes_are_still_served_when_the_daily_limit_is_used_up()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi(settings: ("Routes:MaxGoogleCallsPerDay", "2"));
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues));

        var again = await LegsAsync(await WalkAsync(client, venues));

        Assert.Equal(2, again.Legs.Count);
    }

    [Fact]
    public async Task The_daily_limit_starts_over_the_next_day()
    {
        var venues = await VenuesAsync(3);
        using var api = StartApi(settings: ("Routes:MaxGoogleCallsPerDay", "2"));
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkAsync(client, venues[0], venues[1], venues[2]));
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await WalkAsync(client, venues[2], venues[0])).StatusCode);

        _clock.Advance(TimeSpan.FromDays(1));

        await LegsAsync(await WalkAsync(client, venues[2], venues[0]));
    }

    [Fact]
    public async Task Answers_503_without_a_key_but_still_serves_stored_routes()
    {
        var venues = await VenuesAsync(2);
        using (var withKey = StartApi())
            await LegsAsync(await WalkAsync(await SignedInAsync(withKey), venues));
        var calls = _source.Calls;

        using var withoutKey = StartApi(apiKey: null);
        var client = await SignedInAsync(withoutKey);

        await LegsAsync(await WalkAsync(client, venues));
        var other = await VenuesAsync(3);
        var unavailable = await WalkAsync(client, other[1], other[2]);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, unavailable.StatusCode);
        Assert.Equal(calls, _source.Calls);
    }

    [Fact]
    public async Task Answers_503_when_google_cannot_be_reached_and_keeps_what_it_got()
    {
        var venues = await VenuesAsync(3);
        _source.FailAfter(1);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await WalkAsync(client, venues);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Contains("could not be looked up", await response.Content.ReadAsStringAsync());
        Assert.Equal(1, await _database.WithDbAsync(db => db.WalkingLegs.CountAsync()));

        // The retry only asks for the pair that failed.
        _source.Recover();
        await LegsAsync(await WalkAsync(client, venues));
        Assert.Equal(2, _source.Calls); // the first pair from before, then only the second
    }

    [Fact]
    public async Task Never_sends_the_key_to_the_app()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi(apiKey: "super-secret-routes-key");
        var client = await SignedInAsync(api);

        var response = await WalkAsync(client, venues);

        Assert.DoesNotContain("super-secret-routes-key", await response.Content.ReadAsStringAsync());
        Assert.DoesNotContain("super-secret-routes-key", string.Join('\n', _database.Logs.Messages));
    }

    [Fact]
    public async Task Also_gives_the_walk_from_where_the_person_is_to_the_first_stop()
    {
        var venues = await VenuesAsync(3);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var route = await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));

        Assert.Equal(2, route.Legs.Count);
        var origin = route.OriginLeg!;
        Assert.Equal(venues[0], origin.ToVenueId);
        Assert.Equal(FakeRouteSource.Meters, origin.DistanceMeters);
        Assert.Equal(FakeRouteSource.Polyline, origin.EncodedPolyline);
        Assert.Equal(3, _source.Calls); // two stop legs and the walk from the position
    }

    [Fact]
    public async Task Gives_no_origin_leg_when_no_position_was_sent()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();

        var route = await LegsAsync(await WalkAsync(await SignedInAsync(api), venues));

        Assert.Null(route.OriginLeg);
    }

    [Fact]
    public async Task One_stop_is_enough_with_a_position()
    {
        var venues = await VenuesAsync(1);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var route = await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));

        Assert.Empty(route.Legs);
        Assert.Equal(venues[0], route.OriginLeg!.ToVenueId);
    }

    [Fact]
    public async Task Asks_google_from_the_position_to_the_first_stop_rounded_to_about_ten_metres()
    {
        var venues = await VenuesAsync(1);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        await LegsAsync(await WalkFromAsync(client, latitude + 0.00004, longitude - 0.00003, venues));

        var (from, to) = Assert.Single(_source.Lookups);
        Assert.Equal(Math.Round(latitude, 4), from.Latitude);
        Assert.Equal(Math.Round(longitude, 4), from.Longitude);
        var venue = await _database.WithDbAsync(db => db.Venues.SingleAsync(v => v.Id == venues[0]));
        Assert.Equal((venue.Latitude, venue.Longitude), to);
    }

    [Fact]
    public async Task Never_stores_the_position()
    {
        var venues = await VenuesAsync(2);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));

        // Only the walk between the stops is kept, none from the position
        Assert.Equal(1, await _database.WithDbAsync(db => db.WalkingLegs.CountAsync()));
        var rounded = Math.Round(latitude, 4).ToString("0.0000", System.Globalization.CultureInfo.InvariantCulture);
        Assert.DoesNotContain(rounded, string.Join('\n', _database.Logs.Messages));
    }

    [Fact]
    public async Task Reuses_the_walk_from_the_same_spot_for_a_few_minutes()
    {
        var venues = await VenuesAsync(1);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi();
        var client = await SignedInAsync(api);
        await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));

        // A few metres away is the same spot; another account asking from it shares the walk.
        await LegsAsync(await WalkFromAsync(client, latitude + 0.00002, longitude, venues));
        await LegsAsync(await WalkFromAsync(await SignedInAsync(api), latitude, longitude, venues));
        Assert.Equal(1, _source.Calls);

        // Further away is another walk.
        await LegsAsync(await WalkFromAsync(client, latitude + 0.001, longitude, venues));
        Assert.Equal(2, _source.Calls);

        // And after ten minutes the first one is looked up again.
        _clock.Advance(TimeSpan.FromMinutes(11));
        await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));
        Assert.Equal(3, _source.Calls);
    }

    [Fact]
    public async Task Refuses_a_position_too_far_from_the_first_stop_to_walk()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        // About 55 km north of Lleida
        var response = await WalkFromAsync(client, 42.1, 0.62, venues);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("too far", await response.Content.ReadAsStringAsync());
        Assert.Equal(0, _source.Calls);
    }

    [Theory]
    [InlineData(91, 0)]
    [InlineData(-91, 0)]
    [InlineData(0, 181)]
    [InlineData(0, -181)]
    public async Task Refuses_a_position_that_is_not_on_the_earth(double latitude, double longitude)
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await WalkFromAsync(client, latitude, longitude, venues);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task Still_gives_the_stop_legs_when_the_walk_from_the_position_cannot_be_looked_up()
    {
        var venues = await VenuesAsync(2);
        var (latitude, longitude) = await NearAsync(venues[0]);
        _source.FailAfter(1); // the leg between the stops works, then Google fails
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var route = await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));

        Assert.Single(route.Legs);
        Assert.Null(route.OriginLeg);
    }

    [Fact]
    public async Task Gives_no_walk_from_the_position_without_a_key_but_serves_stored_routes()
    {
        var venues = await VenuesAsync(2);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using (var withKey = StartApi())
            await LegsAsync(await WalkAsync(await SignedInAsync(withKey), venues));
        var calls = _source.Calls;

        using var withoutKey = StartApi(apiKey: null);
        var route = await LegsAsync(await WalkFromAsync(await SignedInAsync(withoutKey), latitude, longitude, venues));

        Assert.Single(route.Legs);
        Assert.Null(route.OriginLeg);
        Assert.Equal(calls, _source.Calls);
    }

    [Fact]
    public async Task Counts_the_walks_from_positions_in_the_daily_limit()
    {
        var venues = await VenuesAsync(2);
        var (latitude, longitude) = await NearAsync(venues[0]);
        using var api = StartApi(settings: ("Routes:MaxGoogleCallsPerDay", "2"));
        var client = await SignedInAsync(api);

        // One stop leg and one walk from here use up the two lookups of the day.
        var first = await LegsAsync(await WalkFromAsync(client, latitude, longitude, venues));
        Assert.NotNull(first.OriginLeg);

        // From another spot there is no lookup left: no walk from here, but the stored leg is still there.
        var second = await LegsAsync(await WalkFromAsync(client, latitude + 0.005, longitude, venues));
        Assert.Null(second.OriginLeg);
        Assert.Single(second.Legs);
        Assert.Equal(2, _source.Calls);
    }

    [Fact]
    public async Task Needs_an_account()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();

        var response = await WalkAsync(api.CreateClient(), venues);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(9)]
    public async Task Refuses_too_few_or_too_many_stops(int count)
    {
        var all = await VenuesAsync(9);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await WalkAsync(client, [.. all.Take(count)]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task Refuses_a_stop_that_follows_itself()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await WalkAsync(client, venues[0], venues[0], venues[1]);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task Refuses_venues_that_do_not_exist_so_the_key_cannot_look_up_arbitrary_places()
    {
        var venues = await VenuesAsync(1);
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await WalkAsync(client, venues[0], 999_999);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("999999", await response.Content.ReadAsStringAsync());
        Assert.Equal(0, _source.Calls);
    }

    [Fact]
    public async Task Refuses_a_request_without_venues()
    {
        using var api = StartApi();
        var client = await SignedInAsync(api);

        var response = await client.PostAsJsonAsync("/api/routes/walking", new { });

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Limits_how_many_requests_an_account_can_make_in_a_minute()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi(settings: ("RateLimiting:RoutesPerMinute", "3"));
        var client = await SignedInAsync(api);

        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.OK, (await WalkAsync(client, venues)).StatusCode);
        var limited = await WalkAsync(client, venues);

        Assert.Equal(HttpStatusCode.TooManyRequests, limited.StatusCode);
        Assert.Contains("routes", await limited.Content.ReadAsStringAsync());
        Assert.True(limited.Headers.Contains("Retry-After"));

        // Another account has its own allowance.
        Assert.Equal(HttpStatusCode.OK, (await WalkAsync(await SignedInAsync(api), venues)).StatusCode);
    }

    [Fact]
    public async Task Limits_how_many_requests_everyone_can_make_in_a_day()
    {
        var venues = await VenuesAsync(2);
        using var api = StartApi(settings: ("RateLimiting:RoutesPerDay", "2"));

        Assert.Equal(HttpStatusCode.OK, (await WalkAsync(await SignedInAsync(api), venues)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await WalkAsync(await SignedInAsync(api), venues)).StatusCode);

        Assert.Equal(HttpStatusCode.TooManyRequests, (await WalkAsync(await SignedInAsync(api), venues)).StatusCode);
    }

    [Fact]
    public async Task The_route_limits_do_not_apply_to_other_endpoints()
    {
        using var api = StartApi(settings: ("RateLimiting:RoutesPerMinute", "1"));
        var client = await SignedInAsync(api);

        for (var i = 0; i < 3; i++)
            Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/saved-plans")).StatusCode);
    }

    private sealed class Clock(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;
        public void Advance(TimeSpan by) => _now += by;
        public override DateTimeOffset GetUtcNow() => _now;
    }

    private sealed class FakeRouteSource : IRouteSource
    {
        public const int Meters = 640;
        public const int Seconds = 480;
        public const string Polyline = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";

        private int? _failFrom;

        public int Calls { get; private set; }

        public List<((double Latitude, double Longitude) From, (double Latitude, double Longitude) To)> Lookups { get; } = [];

        /// <summary>Answers this many more lookups, then fails the rest.</summary>
        public void FailAfter(int lookups) => _failFrom = Calls + lookups;

        public void Recover() => _failFrom = null;

        public Task<FetchedLeg> FetchAsync(
            (double Latitude, double Longitude) from, (double Latitude, double Longitude) to,
            CancellationToken cancellationToken)
        {
            if (_failFrom is { } limit && Calls >= limit)
                throw new RouteSourceException("The Routes API could not be reached.");
            Calls++;
            Lookups.Add((from, to));
            return Task.FromResult(new FetchedLeg(Meters, Seconds, Polyline));
        }
    }
}

// The Google Routes client on its own, with a fake HTTP response.
public sealed class GoogleRouteSourceTests
{
    private static readonly (double, double) Teresa = (41.6176, 0.62);
    private static readonly (double, double) Legend = (41.6205, 0.6261);

    private static (GoogleRouteSource Source, OpenAiClientTests.FakeHandler Handler) SourceAnswering(
        HttpStatusCode status, string json, string? apiKey = "test-key")
    {
        var handler = new OpenAiClientTests.FakeHandler([
            _ => Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            }),
        ]);
        var source = new GoogleRouteSource(
            new HttpClient(handler) { BaseAddress = new Uri("https://routes.googleapis.com/") },
            Microsoft.Extensions.Options.Options.Create(new RoutesOptions { ApiKey = apiKey }),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<GoogleRouteSource>.Instance);
        return (source, handler);
    }

    private const string Good =
        """{"routes":[{"distanceMeters":640,"duration":"481s","polyline":{"encodedPolyline":"_p~iF~ps|U"}}]}""";

    [Fact]
    public async Task Reads_the_distance_the_time_and_the_path()
    {
        var (source, _) = SourceAnswering(HttpStatusCode.OK, Good);

        var leg = await source.FetchAsync(Teresa, Legend, CancellationToken.None);

        Assert.Equal(new FetchedLeg(640, 481, "_p~iF~ps|U"), leg);
    }

    [Fact]
    public async Task Asks_for_a_walking_route_and_only_the_fields_it_uses()
    {
        var (source, handler) = SourceAnswering(HttpStatusCode.OK, Good, apiKey: "the-key");

        await source.FetchAsync(Teresa, Legend, CancellationToken.None);

        var (request, body) = Assert.Single(handler.Requests);
        Assert.Equal("https://routes.googleapis.com/directions/v2:computeRoutes", request.RequestUri!.ToString());
        Assert.Equal("the-key", request.Headers.GetValues("X-Goog-Api-Key").Single());
        Assert.Equal(
            "routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline",
            request.Headers.GetValues("X-Goog-FieldMask").Single());
        using var json = JsonDocument.Parse(body);
        Assert.Equal("WALK", json.RootElement.GetProperty("travelMode").GetString());
        var origin = json.RootElement.GetProperty("origin").GetProperty("location").GetProperty("latLng");
        Assert.Equal(41.6176, origin.GetProperty("latitude").GetDouble());
        Assert.Equal(0.62, origin.GetProperty("longitude").GetDouble());
        var destination = json.RootElement.GetProperty("destination").GetProperty("location").GetProperty("latLng");
        Assert.Equal(41.6205, destination.GetProperty("latitude").GetDouble());
    }

    [Fact]
    public async Task Never_sends_the_key_in_the_address()
    {
        var (source, handler) = SourceAnswering(HttpStatusCode.OK, Good, apiKey: "the-key");

        await source.FetchAsync(Teresa, Legend, CancellationToken.None);

        Assert.DoesNotContain("the-key", handler.Requests.Single().Request.RequestUri!.ToString());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    public async Task Does_not_call_google_without_a_key(string? apiKey)
    {
        var (source, handler) = SourceAnswering(HttpStatusCode.OK, Good, apiKey);

        await Assert.ThrowsAsync<RouteSourceException>(() => source.FetchAsync(Teresa, Legend, CancellationToken.None));

        Assert.Empty(handler.Requests);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task Fails_clearly_when_google_refuses(HttpStatusCode status)
    {
        var (source, _) = SourceAnswering(status, """{"error":{"message":"The key is not valid."}}""");

        var failure = await Assert.ThrowsAsync<RouteSourceException>(
            () => source.FetchAsync(Teresa, Legend, CancellationToken.None));

        Assert.Contains(((int)status).ToString(), failure.Message);
        Assert.DoesNotContain("test-key", failure.Message);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"routes":[]}""")]
    [InlineData("""{"routes":[{"distanceMeters":640,"duration":"481s"}]}""")]
    [InlineData("""{"routes":[{"distanceMeters":640,"polyline":{"encodedPolyline":"abc"}}]}""")]
    [InlineData("""{"routes":[{"duration":"481s","polyline":{"encodedPolyline":"abc"}}]}""")]
    [InlineData("""{"routes":[{"distanceMeters":640,"duration":"soon","polyline":{"encodedPolyline":"abc"}}]}""")]
    [InlineData("""{"routes":[{"distanceMeters":-5,"duration":"481s","polyline":{"encodedPolyline":"abc"}}]}""")]
    public async Task Rejects_an_answer_without_a_complete_route(string json)
    {
        var (source, _) = SourceAnswering(HttpStatusCode.OK, json);

        await Assert.ThrowsAsync<RouteSourceException>(() => source.FetchAsync(Teresa, Legend, CancellationToken.None));
    }

    [Theory]
    [InlineData("481s", 481)]
    [InlineData("481.6s", 482)]
    [InlineData("0s", 0)]
    public async Task Reads_durations_written_in_seconds(string duration, int expected)
    {
        var (source, _) = SourceAnswering(HttpStatusCode.OK,
            $$$"""{"routes":[{"distanceMeters":10,"duration":"{{{duration}}}","polyline":{"encodedPolyline":"abc"}}]}""");

        Assert.Equal(expected, (await source.FetchAsync(Teresa, Legend, CancellationToken.None)).DurationSeconds);
    }

    [Fact]
    public async Task Reports_an_unreachable_google_as_a_route_error()
    {
        var handler = new OpenAiClientTests.FakeHandler([_ => throw new HttpRequestException("no network")]);
        var source = new GoogleRouteSource(
            new HttpClient(handler) { BaseAddress = new Uri("https://routes.googleapis.com/") },
            Microsoft.Extensions.Options.Options.Create(new RoutesOptions { ApiKey = "k" }),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<GoogleRouteSource>.Instance);

        await Assert.ThrowsAsync<RouteSourceException>(() => source.FetchAsync(Teresa, Legend, CancellationToken.None));
    }

    [Fact]
    public async Task Reports_a_slow_google_as_a_route_error()
    {
        var handler = new OpenAiClientTests.FakeHandler([_ => throw new TaskCanceledException("timed out")]);
        var source = new GoogleRouteSource(
            new HttpClient(handler) { BaseAddress = new Uri("https://routes.googleapis.com/") },
            Microsoft.Extensions.Options.Options.Create(new RoutesOptions { ApiKey = "k" }),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<GoogleRouteSource>.Instance);

        await Assert.ThrowsAsync<RouteSourceException>(() => source.FetchAsync(Teresa, Legend, CancellationToken.None));
    }
}
