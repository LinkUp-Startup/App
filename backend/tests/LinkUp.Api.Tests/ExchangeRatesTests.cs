using System.Net;
using System.Net.Http.Json;
using System.Text;
using LinkUp.Api.Dtos;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LinkUp.Api.Tests;

// Exchange rates cached on the server (#316), against a real PostgreSQL with a fake rate source and clock.
public sealed class ExchangeRatesTests : IDisposable
{
    private static readonly DateTimeOffset Start = new(2026, 12, 4, 17, 0, 0, TimeSpan.Zero);
    private static readonly DateOnly Today = new(2026, 12, 4);

    private readonly AuthApiFactory _database = new();
    private readonly FakeRateSource _source = new();
    private readonly ManualClock _clock = new(Start);

    public void Dispose() => _database.Dispose();

    // One running API on the shared test database. A second call is a restart: same database, empty memory.
    private WebApplicationFactory<Program> StartApi() => _database.WithWebHostBuilder(builder =>
        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll<IExchangeRateSource>();
            services.AddSingleton<IExchangeRateSource>(_source);
            services.RemoveAll<TimeProvider>();
            services.AddSingleton<TimeProvider>(_clock);
        }));

    private static async Task<ExchangeRatesDto> GetRatesAsync(WebApplicationFactory<Program> api)
    {
        var response = await api.CreateClient().GetAsync("/api/exchange-rates");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ExchangeRatesDto>())!;
    }

    [Fact]
    public async Task Fetches_the_rates_once_and_serves_them_from_the_cache()
    {
        _source.Succeed(Today, ("USD", 1.0801m), ("GBP", 0.83413m));
        using var api = StartApi();

        var first = await GetRatesAsync(api);
        var second = await GetRatesAsync(api);

        Assert.Equal("EUR", first.Base);
        Assert.Equal(Today, first.Date);
        Assert.Equal(new Dictionary<string, decimal> { ["EUR"] = 1m, ["GBP"] = 0.83413m, ["USD"] = 1.0801m }, first.Rates);
        Assert.Equal(first.Rates, second.Rates);
        Assert.Equal(1, _source.Calls);
    }

    [Fact]
    public async Task Offers_only_euros_when_the_source_has_never_answered()
    {
        _source.Fail();
        using var api = StartApi();

        var rates = await GetRatesAsync(api);

        Assert.Null(rates.Date);
        Assert.Equal(new Dictionary<string, decimal> { ["EUR"] = 1m }, rates.Rates);
    }

    [Fact]
    public async Task Keeps_serving_the_last_rates_when_the_source_goes_down()
    {
        _source.Succeed(Today, ("USD", 1.08m));
        using var api = StartApi();
        await GetRatesAsync(api);

        _source.Fail();
        _clock.Advance(TimeSpan.FromDays(1)); // old enough to fetch again
        var rates = await GetRatesAsync(api);

        Assert.Equal(2, _source.Calls);
        Assert.Equal(Today, rates.Date);
        Assert.Equal(1.08m, rates.Rates["USD"]);
    }

    [Fact]
    public async Task A_restart_while_the_source_is_down_still_has_the_stored_rates()
    {
        _source.Succeed(Today, ("USD", 1.08m));
        using (var before = StartApi())
            await GetRatesAsync(before);

        _source.Fail();
        _clock.Advance(TimeSpan.FromDays(1));
        using var after = StartApi();
        var rates = await GetRatesAsync(after);

        Assert.Equal(Today, rates.Date);
        Assert.Equal(1.08m, rates.Rates["USD"]);
    }

    [Fact]
    public async Task Rates_stored_recently_are_used_after_a_restart_without_asking_the_source()
    {
        _source.Succeed(Today, ("USD", 1.08m));
        using (var before = StartApi())
            await GetRatesAsync(before);

        _clock.Advance(TimeSpan.FromHours(1));
        using var after = StartApi();
        await GetRatesAsync(after);

        Assert.Equal(1, _source.Calls);
    }

    [Fact]
    public async Task Leaves_a_failing_source_alone_for_a_while_before_trying_again()
    {
        _source.Fail();
        using var api = StartApi();
        await GetRatesAsync(api);

        _clock.Advance(TimeSpan.FromMinutes(5));
        await GetRatesAsync(api);
        Assert.Equal(1, _source.Calls); // within the 15 minutes after the failure

        _source.Succeed(Today, ("USD", 1.08m));
        _clock.Advance(TimeSpan.FromMinutes(11));
        var rates = await GetRatesAsync(api);
        Assert.Equal(2, _source.Calls);
        Assert.Equal(1.08m, rates.Rates["USD"]);
    }

    [Fact]
    public async Task Fetches_again_once_the_rates_are_half_a_day_old()
    {
        _source.Succeed(Today, ("USD", 1.08m));
        using var api = StartApi();
        await GetRatesAsync(api);

        _clock.Advance(TimeSpan.FromHours(11));
        await GetRatesAsync(api);
        Assert.Equal(1, _source.Calls);

        _source.Succeed(Today.AddDays(1), ("USD", 1.09m));
        _clock.Advance(TimeSpan.FromHours(2));
        var rates = await GetRatesAsync(api);
        Assert.Equal(2, _source.Calls);
        Assert.Equal(Today.AddDays(1), rates.Date);
        Assert.Equal(1.09m, rates.Rates["USD"]);
    }

    private sealed class FakeRateSource : IExchangeRateSource
    {
        private Func<FetchedRates> _next = () => throw new HttpRequestException("not set up");

        public int Calls { get; private set; }

        public void Succeed(DateOnly date, params (string Currency, decimal PerEuro)[] rates) =>
            _next = () => new FetchedRates(date, rates.ToDictionary(r => r.Currency, r => r.PerEuro));

        public void Fail() => _next = () => throw new HttpRequestException("The rate source is down.");

        public Task<FetchedRates> FetchAsync(CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(_next());
        }
    }

    private sealed class ManualClock(DateTimeOffset now) : TimeProvider
    {
        private DateTimeOffset _now = now;
        public void Advance(TimeSpan by) => _now += by;
        public override DateTimeOffset GetUtcNow() => _now;
    }
}

// The Frankfurter client on its own, with a fake HTTP response.
public sealed class FrankfurterRateSourceTests
{
    private static FrankfurterRateSource SourceAnswering(HttpStatusCode status, string json) =>
        new(new HttpClient(new OpenAiClientTests.FakeHandler([
            _ => Task.FromResult(new HttpResponseMessage(status)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            }),
        ])) { BaseAddress = new Uri("https://api.frankfurter.dev/v1/") });

    [Fact]
    public async Task Reads_the_european_central_bank_rates()
    {
        var source = SourceAnswering(HttpStatusCode.OK,
            """{"amount":1.0,"base":"EUR","date":"2026-12-04","rates":{"GBP":0.83413,"USD":1.0801}}""");

        var rates = await source.FetchAsync(CancellationToken.None);

        Assert.Equal(new DateOnly(2026, 12, 4), rates.Date);
        Assert.Equal(1.0801m, rates.PerEuro["USD"]);
        Assert.Equal(0.83413m, rates.PerEuro["GBP"]);
    }

    [Theory]
    [InlineData("""{"base":"USD","date":"2026-12-04","rates":{"EUR":0.92}}""")]
    [InlineData("""{"base":"EUR","date":"2026-12-04","rates":{}}""")]
    [InlineData("""{"base":"EUR","date":"2026-12-04","rates":{"USD":0}}""")]
    public async Task Rejects_rates_it_cannot_trust(string json)
    {
        var source = SourceAnswering(HttpStatusCode.OK, json);

        await Assert.ThrowsAsync<InvalidDataException>(() => source.FetchAsync(CancellationToken.None));
    }

    [Fact]
    public async Task Fails_when_the_source_returns_an_error()
    {
        var source = SourceAnswering(HttpStatusCode.ServiceUnavailable, "{}");

        await Assert.ThrowsAsync<HttpRequestException>(() => source.FetchAsync(CancellationToken.None));
    }
}
