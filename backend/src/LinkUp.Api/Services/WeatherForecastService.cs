using System.Text.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

public sealed class WeatherForecastService(
    IMemoryCache cache, IServiceScopeFactory scopes, TimeProvider clock,
    IOptions<WeatherOptions> options, ILogger<WeatherForecastService> logger) : IWeatherForecastService
{
    private readonly Lock _entries = new();

    // Each range refreshes independently. A short failure cooldown also coalesces requests during outages.
    private sealed class Entry
    {
        public SemaphoreSlim Gate { get; } = new(1, 1);
        public DateTimeOffset RetryAfter { get; set; }
        public DateTimeOffset? FetchedAt { get; set; }
        public IReadOnlyList<WeatherHour> Hours { get; set; } = [];
    }

    private readonly record struct Window(DateTimeOffset FirstEnd, DateTimeOffset LastEnd);

    public async Task<WeatherForecast> GetForecastAsync(DateTimeOffset start, DateTimeOffset end,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var zone = VenueQueries.VenueTimeZone;
        var localStart = TimeZoneInfo.ConvertTime(start, zone);
        var localEnd = TimeZoneInfo.ConvertTime(end, zone);
        var today = TimeZoneInfo.ConvertTime(clock.GetUtcNow(), zone).Date;
        var unavailable = new WeatherForecast("Lleida", localStart, localEnd, ForecastStatus.Unavailable, null, []);
        if (end <= start || end - start > NightPreferencesDto.MaxDuration ||
            localStart.Date < today || (localEnd.Date - today).Days >= 16)
            return unavailable;

        // A partial visit needs every overlapping hour. An exact closing boundary adds no extra hour.
        var first = start.UtcTicks / TimeSpan.TicksPerHour + 1;
        var last = (end.UtcTicks - 1) / TimeSpan.TicksPerHour + 1;
        var window = new Window(new(first * TimeSpan.TicksPerHour, TimeSpan.Zero),
            new(last * TimeSpan.TicksPerHour, TimeSpan.Zero));
        var settings = options.Value;
        Entry entry;
        lock (_entries)
        {
            entry = cache.GetOrCreate(window, item =>
            {
                item.SlidingExpiration = TimeSpan.FromMinutes(settings.MaxAgeMinutes);
                return new Entry();
            })!;
        }

        await entry.Gate.WaitAsync(cancellationToken);
        try
        {
            WeatherForecast Result(ForecastStatus status) =>
                new("Lleida", localStart, localEnd, status, entry.FetchedAt, entry.Hours);

            var now = clock.GetUtcNow();
            if (now - entry.FetchedAt < TimeSpan.FromMinutes(settings.RefreshMinutes))
                return Result(ForecastStatus.Cached);

            if (now >= entry.RetryAfter)
            {
                try
                {
                    await using var scope = scopes.CreateAsyncScope();
                    var client = scope.ServiceProvider.GetRequiredService<OpenMeteoClient>();
                    entry.Hours = await client.FetchAsync(window.FirstEnd, window.LastEnd, cancellationToken);
                    entry.FetchedAt = clock.GetUtcNow();
                    return Result(ForecastStatus.Fetched);
                }
                catch (Exception ex) when (ex is HttpRequestException or IOException or InvalidDataException
                    or JsonException or NotSupportedException or OperationCanceledException)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    entry.RetryAfter = clock.GetUtcNow().AddMinutes(1);
                    logger.LogWarning(ex, "Forecast unavailable for Lleida from {Start} to {End}", localStart, localEnd);
                }
            }

            return clock.GetUtcNow() - entry.FetchedAt < TimeSpan.FromMinutes(settings.MaxAgeMinutes)
                ? Result(ForecastStatus.Stale)
                : unavailable;
        }
        finally
        {
            entry.Gate.Release();
        }
    }
}
