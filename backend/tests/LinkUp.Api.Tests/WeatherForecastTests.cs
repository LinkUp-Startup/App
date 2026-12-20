using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Nodes;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;

namespace LinkUp.Api.Tests;

public sealed class WeatherForecastTests : IDisposable
{
    // Friday 21:00 in Lleida.
    private static readonly DateTimeOffset Start = new(2026, 12, 4, 20, 0, 0, TimeSpan.Zero);
    private readonly ForecastClock _clock = new(Start.AddHours(-2));
    private readonly ForecastHandler _handler = new(_ => Task.FromResult(Forecast(Start, 1)));
    private readonly ApiFactory _factory = new() { UseRealForecastService = true };
    private readonly WebApplicationFactory<Program> _api;
    private readonly IWeatherForecastService _weather;

    public WeatherForecastTests()
    {
        _api = _factory.WithWebHostBuilder(builder => builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<TimeProvider>(_clock);
            services.AddHttpClient(nameof(OpenMeteoClient)).ConfigurePrimaryHttpMessageHandler(() => _handler);
        }));
        _weather = _api.Services.GetRequiredService<IWeatherForecastService>();
    }

    public void Dispose() => _factory.Dispose();

    private static HttpResponseMessage Forecast(DateTimeOffset start, int count, double amount = 1.5)
    {
        var hours = Enumerable.Range(1, count).ToArray();
        return new HttpResponseMessage
        {
            Content = JsonContent.Create(new
            {
                hourly = new
                {
                    time = hours.Select(i => start.AddHours(i).ToUnixTimeSeconds()),
                    temperature_2m = hours.Select(i => 10.5 - i),
                    precipitation_probability = hours.Select(i => i * 10),
                    precipitation = hours.Select(_ => amount),
                    rain = hours.Select(_ => 1.0),
                    showers = hours.Select(_ => 0.5),
                    weather_code = hours.Select(_ => 61)
                }
            })
        };
    }

    private Task<WeatherForecast> GetAsync() => _weather.GetForecastAsync(Start, Start.AddHours(1));

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Unsupported_response_encoding_uses_the_normal_failure_policy(bool cached)
    {
        var first = cached ? await GetAsync() : null;
        _clock.Now = _clock.Now.AddMinutes(30);
        _handler.Respond = _ =>
        {
            var content = new StringContent("{}");
            content.Headers.ContentType!.CharSet = "unknown-weather-encoding";
            return Task.FromResult(new HttpResponseMessage { Content = content });
        };
        var result = await GetAsync();
        if (first is null) AssertUnavailable(result);
        else Assert.Equal(first with { Status = ForecastStatus.Stale }, result);
        Assert.Equal(cached ? 2 : 1, _handler.Calls.Count);
    }

    [Fact]
    public async Task A_failed_concurrent_refresh_keeps_the_snapshot_and_other_windows_independent()
    {
        var original = await GetAsync();
        _clock.Now = _clock.Now.AddMinutes(30);
        var pending = new TaskCompletionSource<HttpResponseMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        _handler.Respond = _ => pending.Task;
        var refresh = GetAsync();
        var follower = GetAsync();
        using var cts = new CancellationTokenSource();
        var cancelled = _weather.GetForecastAsync(Start, Start.AddHours(1), cts.Token);
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => cancelled);
        pending.SetResult(new HttpResponseMessage(HttpStatusCode.TooManyRequests));
        var stale = original with { Status = ForecastStatus.Stale };
        Assert.Equal(stale, await refresh);
        Assert.Equal(stale, await follower);
        Assert.Equal(2, _handler.Calls.Count);

        var next = Start.AddHours(1);
        _handler.Respond = _ => Task.FromResult(Forecast(next, 1, 8));
        var adjacent = await _weather.GetForecastAsync(next, next.AddHours(1));
        Assert.Equal(ForecastStatus.Fetched, adjacent.Status);
        Assert.Equal(8, Assert.Single(adjacent.Hours).PrecipitationMm);
        Assert.Equal(stale, await GetAsync());
        Assert.Equal(3, _handler.Calls.Count);
    }

    [Fact]
    public async Task The_sixteenth_local_date_is_available_but_crossing_into_the_next_date_is_not()
    {
        // 23:30 UTC is already the following calendar day in Madrid.
        _clock.Now = new DateTimeOffset(2026, 12, 3, 23, 30, 0, TimeSpan.Zero);
        var last = Start.AddDays(15);
        _handler.Respond = _ => Task.FromResult(Forecast(last, 1));
        var result = await _weather.GetForecastAsync(last, last.AddHours(1));
        Assert.Equal(ForecastStatus.Fetched, result.Status);
        Assert.Equal(last.AddHours(1), Assert.Single(result.Hours).EndTime);
        AssertUnavailable(await _weather.GetForecastAsync(last, last.AddHours(4)));
        Assert.Single(_handler.Calls);
    }

    [Fact]
    public async Task Outdoor_filter_reuses_a_dry_forecast_but_blocks_visits_after_failed_refresh()
    {
        var patio = PlanTestData.Venue(1);
        patio.Setting = VenueSetting.Outdoor;
        var hour = MinimalHour();
        hour["precipitation"] = new JsonArray(0.0);
        _handler.Respond = _ => Task.FromResult(new HttpResponseMessage
        {
            Content = JsonContent.Create(new { hourly = hour })
        });
        Task<OutdoorAvailability?> Check() =>
            OutdoorAvailability.ForAsync(_weather, [patio], Start, Start.AddHours(1), default);

        Assert.Null(await Check());
        _handler.Respond = _ => throw new HttpRequestException("offline");
        Assert.Null(await Check());
        Assert.Single(_handler.Calls);
        _clock.Now = _clock.Now.AddMinutes(30);
        var stale = await Check();
        Assert.NotNull(stale);
        Assert.False(stale.Allows(patio, Start, Start.AddHours(1)));
        Assert.Equal(2, _handler.Calls.Count);
    }

    [Fact]
    public async Task Overnight_uses_Lleida_and_the_five_preceding_hour_totals_through_02()
    {
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 5));
        var result = await _weather.GetForecastAsync(Start, Start.AddHours(5));
        var uri = Assert.Single(_handler.Calls);
        Assert.Equal("https://api.open-meteo.com/v1/forecast", uri.GetLeftPart(UriPartial.Path));
        var query = QueryHelpers.ParseQuery(uri.Query);
        Assert.Equal("41.6164", query["latitude"].ToString());
        Assert.Equal("0.6236", query["longitude"].ToString());
        Assert.Equal("GMT", query["timezone"].ToString());
        Assert.Equal("unixtime", query["timeformat"].ToString());
        Assert.Equal("2026-12-04T21:00", query["start_hour"].ToString());
        Assert.Equal("2026-12-05T01:00", query["end_hour"].ToString());
        Assert.Equal("temperature_2m,precipitation_probability,precipitation,rain,showers,weather_code",
            query["hourly"].ToString());
        Assert.Equal("Lleida", result.Location);
        Assert.Equal(ForecastStatus.Fetched, result.Status);
        Assert.Equal(_clock.Now, result.FetchedAt);
        Assert.Equal(21, result.StartTime.Hour);
        Assert.Equal(new[] { 22, 23, 0, 1, 2 }, result.Hours.Select(h => h.EndTime.Hour));
        Assert.Equal(5, result.Hours[^1].EndTime.Day);
        var last = result.Hours[^1];
        Assert.Equal(Start.AddHours(5), last.EndTime);
        Assert.Equal(5.5, last.TemperatureCelsius);
        Assert.Equal(50, last.PrecipitationProbabilityPercent);
        Assert.Equal(1.5, last.PrecipitationMm);
        Assert.Equal(1, last.RainMm);
        Assert.Equal(0.5, last.ShowersMm);
        Assert.Equal(61, last.WeatherCode);
    }

    [Theory]
    [InlineData(3, 29, 1, 3, 2)]
    [InlineData(10, 25, 2, 2, 1)]
    public async Task Madrid_clock_change_preserves_elapsed_hours(int month, int day, int firstOffset,
        int secondHour, int secondOffset)
    {
        var start = new DateTimeOffset(2026, month, day, 0, 0, 0, TimeSpan.Zero);
        _clock.Now = start.AddHours(-1);
        _handler.Respond = _ => Task.FromResult(Forecast(start, 2));
        var result = await _weather.GetForecastAsync(start, start.AddHours(2));
        Assert.Equal(TimeSpan.FromHours(firstOffset), result.StartTime.Offset);
        Assert.Equal(secondHour, result.Hours[0].EndTime.Hour);
        Assert.Equal(TimeSpan.FromHours(secondOffset), result.Hours[0].EndTime.Offset);
        Assert.Equal(start.AddHours(2), result.Hours[1].EndTime);
    }

    [Fact]
    public async Task Equivalent_partial_windows_share_hours_but_preserve_requested_times_and_dates()
    {
        var first = await GetAsync();
        var later = Start.AddMinutes(10).ToOffset(TimeSpan.FromHours(1));
        var cached = await _weather.GetForecastAsync(later, later.AddMinutes(40));
        Assert.Equal(ForecastStatus.Cached, cached.Status);
        Assert.Equal(later, cached.StartTime);
        Assert.Equal(later.AddMinutes(40), cached.EndTime);
        Assert.Same(first.Hours, cached.Hours);
        Assert.Single(_handler.Calls);

        _handler.Respond = _ => Task.FromResult(Forecast(Start.AddDays(1), 1, 3));
        var tomorrow = await _weather.GetForecastAsync(Start.AddDays(1), Start.AddDays(1).AddHours(1));
        Assert.Equal(3, Assert.Single(tomorrow.Hours).PrecipitationMm);
        Assert.Equal(2, _handler.Calls.Count);
    }

    [Fact]
    public async Task Refresh_replaces_the_snapshot_at_expiration()
    {
        var first = await GetAsync();
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 1, 4));
        _clock.Now = _clock.Now.AddMinutes(29);
        Assert.Equal(first.FetchedAt, (await GetAsync()).FetchedAt);
        Assert.Single(_handler.Calls);
        _clock.Now = _clock.Now.AddMinutes(1);
        Assert.Equal(ForecastStatus.Fetched, (await GetAsync()).Status);
        var cached = await GetAsync();
        Assert.Equal(_clock.Now, cached.FetchedAt);
        Assert.Equal(4, Assert.Single(cached.Hours).PrecipitationMm);
        Assert.Equal(2, _handler.Calls.Count);
    }

    [Fact]
    public async Task Outage_preserves_original_age_then_discards_stale_data_and_recovers()
    {
        var first = await GetAsync();
        _handler.Respond = _ => throw new HttpRequestException("offline");
        _clock.Now = _clock.Now.AddMinutes(29);
        Assert.Equal(ForecastStatus.Cached, (await GetAsync()).Status);
        _clock.Now = _clock.Now.AddMinutes(1);
        var stale = await GetAsync();
        Assert.Equal(ForecastStatus.Stale, stale.Status);
        Assert.Equal(first.FetchedAt, stale.FetchedAt);
        Assert.Same(first.Hours, stale.Hours);
        Assert.Equal(stale, await GetAsync());
        Assert.Equal(2, _handler.Calls.Count);
        _clock.Now = _clock.Now.AddMinutes(90);
        AssertUnavailable(await GetAsync());
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 1));
        _clock.Now = _clock.Now.AddMinutes(1);
        Assert.Equal(ForecastStatus.Fetched, (await GetAsync()).Status);
    }

    [Fact]
    public async Task Simultaneous_requests_share_one_in_flight_fetch()
    {
        var pending = new TaskCompletionSource<HttpResponseMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        _handler.Respond = _ => pending.Task;
        var requests = Enumerable.Range(0, 10).Select(_ => GetAsync()).ToArray();
        pending.SetResult(Forecast(Start, 1));
        var results = await Task.WhenAll(requests);
        Assert.Single(_handler.Calls);
        Assert.Single(results, r => r.Status == ForecastStatus.Fetched);
        Assert.Equal(9, results.Count(r => r.Status == ForecastStatus.Cached));
    }

    [Fact]
    public async Task Caller_cancellation_propagates_and_does_not_poison_cache()
    {
        using var cts = new CancellationTokenSource();
        _handler.Respond = token =>
        {
            cts.Cancel();
            return Task.FromCanceled<HttpResponseMessage>(token);
        };
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            _weather.GetForecastAsync(Start, Start.AddHours(1), cts.Token));
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 1));
        Assert.Equal(ForecastStatus.Fetched, (await GetAsync()).Status);
    }

    [Fact]
    public async Task Unsupported_windows_do_not_call_provider()
    {
        AssertUnavailable(await _weather.GetForecastAsync(Start, Start));
        AssertUnavailable(await _weather.GetForecastAsync(Start, Start.AddHours(13)));
        AssertUnavailable(await _weather.GetForecastAsync(Start.AddDays(-1), Start.AddDays(-1).AddHours(1)));
        AssertUnavailable(await _weather.GetForecastAsync(Start.AddDays(16), Start.AddDays(16).AddHours(1)));
        Assert.Empty(_handler.Calls);
    }

    [Theory]
    [InlineData(429)]
    [InlineData(500)]
    [InlineData(0)]
    [InlineData(-1)]
    public async Task External_failure_is_isolated_and_retried_after_cooldown(int error)
    {
        _handler.Respond = _ => error switch
        {
            0 => throw new HttpRequestException("offline"),
            -1 => throw new TaskCanceledException("timeout"),
            _ => Task.FromResult(new HttpResponseMessage((HttpStatusCode)error))
        };
        AssertUnavailable(await GetAsync());
        AssertUnavailable(await GetAsync());
        Assert.Single(_handler.Calls);
        using var client = _api.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health")).StatusCode);
        _clock.Now = _clock.Now.AddMinutes(1);
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 1));
        Assert.Equal(ForecastStatus.Fetched, (await GetAsync()).Status);
    }

    [Theory]
    [InlineData("")]
    [InlineData("{")]
    [InlineData("null")]
    [InlineData("{}")]
    [InlineData("{\"hourly\": []}")]
    [InlineData("{\"hourly\": {\"time\":[]}}")]
    public async Task Unexpected_payload_returns_unavailable(string json)
    {
        _handler.Respond = _ => Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
        AssertUnavailable(await GetAsync());
    }

    [Theory]
    [InlineData("time", "[0]")]
    [InlineData("time", "null")]
    [InlineData("precipitation", "[]")]
    [InlineData("precipitation", "[null]")]
    [InlineData("precipitation", "[-1]")]
    [InlineData("precipitation_probability", "null")]
    [InlineData("precipitation_probability", "[null]")]
    [InlineData("precipitation_probability", "[101]")]
    [InlineData("precipitation_probability", "[-1]")]
    [InlineData("rain", "[-1]")]
    [InlineData("rain", "[\"NaN\"]")]
    [InlineData("precipitation_probability", "[]")]
    [InlineData("showers", "[-1]")]
    [InlineData("weather_code", "[100]")]
    [InlineData("temperature_2m", "[1e500]")]
    public async Task Invalid_hour_is_never_treated_as_dry(string field, string json)
    {
        var payload = MinimalHour();
        payload[field] = JsonNode.Parse(json);
        _handler.Respond = _ => Task.FromResult(new HttpResponseMessage { Content = JsonContent.Create(new { hourly = payload }) });
        AssertUnavailable(await GetAsync());
    }

    private static JsonObject MinimalHour() => new()
    {
        ["time"] = new JsonArray(Start.AddHours(1).ToUnixTimeSeconds()),
        ["precipitation_probability"] = new JsonArray(30),
        ["precipitation"] = new JsonArray(0.7)
    };

    [Fact]
    public async Task Missing_optional_fields_stay_unknown()
    {
        _handler.Respond = _ => Task.FromResult(new HttpResponseMessage { Content = JsonContent.Create(new { hourly = MinimalHour() }) });
        var result = await GetAsync();
        Assert.Equal(new WeatherHour(Start.AddHours(1), null, 30, 0.7, null, null, null), Assert.Single(result.Hours));
    }

    [Fact]
    public async Task Missing_hour_invalidates_the_whole_night()
    {
        _handler.Respond = _ => Task.FromResult(Forecast(Start, 3));
        AssertUnavailable(await _weather.GetForecastAsync(Start, Start.AddHours(4)));
    }

    private static void AssertUnavailable(WeatherForecast forecast)
    {
        Assert.Equal(ForecastStatus.Unavailable, forecast.Status);
        Assert.Null(forecast.FetchedAt);
        Assert.Empty(forecast.Hours);
    }
}
