using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Services;

public interface IExchangeRateService
{
    /// <summary>The cached rates, fetched again when they are old. Never fails because the rate source is down.</summary>
    Task<ExchangeRatesDto> GetRatesAsync(CancellationToken cancellationToken);
}

/// <summary>
/// Caches the daily exchange rates (#316) in memory and in the database. The source is only asked when the cached
/// rates are older than <see cref="ExchangeRateOptions.RefreshAfterHours"/>, by the first request that needs them.
/// When it is down the last stored rates are served, and it is left alone for
/// <see cref="ExchangeRateOptions.RetryAfterFailureMinutes"/>. Before any fetch has ever worked, only euros are offered.
/// </summary>
public sealed class ExchangeRateService(
    IServiceScopeFactory scopes,
    TimeProvider clock,
    IOptions<ExchangeRateOptions> options,
    ILogger<ExchangeRateService> logger) : IExchangeRateService
{
    private const string Euro = "EUR";

    private readonly SemaphoreSlim _refresh = new(1, 1);
    private Snapshot? _cached;
    private bool _loadedFromDatabase;
    private DateTimeOffset _nextAttempt = DateTimeOffset.MinValue;

    public async Task<ExchangeRatesDto> GetRatesAsync(CancellationToken cancellationToken)
    {
        if (!NeedsRefresh())
            return ToDto(_cached);

        await _refresh.WaitAsync(cancellationToken);
        try
        {
            // Another request may have loaded or refreshed the rates while this one waited.
            if (!_loadedFromDatabase)
            {
                _cached = await LoadStoredAsync(cancellationToken) ?? _cached;
                _loadedFromDatabase = true;
            }
            if (NeedsRefresh())
                await RefreshAsync();
        }
        finally
        {
            _refresh.Release();
        }

        return ToDto(_cached);
    }

    private bool NeedsRefresh()
    {
        if (!_loadedFromDatabase) return true;
        var now = clock.GetUtcNow();
        var fresh = _cached is not null && now - _cached.FetchedAt < TimeSpan.FromHours(options.Value.RefreshAfterHours);
        return !fresh && now >= _nextAttempt;
    }

    private async Task RefreshAsync()
    {
        // Not the caller's token: a fetch that has started is worth finishing for the next request.
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(options.Value.TimeoutSeconds));
        Snapshot snapshot;
        try
        {
            // A fresh typed HttpClient per fetch, as IHttpClientFactory expects; this service lives for the whole app.
            await using var scope = scopes.CreateAsyncScope();
            var source = scope.ServiceProvider.GetRequiredService<IExchangeRateSource>();
            var fetched = await source.FetchAsync(timeout.Token);
            snapshot = new Snapshot(
                fetched.Date,
                clock.GetUtcNow(),
                fetched.PerEuro.Where(r => r.Key != Euro).ToDictionary(r => r.Key, r => r.Value));
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or InvalidDataException
                                       or System.Text.Json.JsonException or NotSupportedException)
        {
            _nextAttempt = clock.GetUtcNow() + TimeSpan.FromMinutes(options.Value.RetryAfterFailureMinutes);
            logger.LogWarning(ex, "Could not fetch exchange rates; serving the rates from {Date} until {NextAttempt}",
                _cached?.Date, _nextAttempt);
            return;
        }

        // Serve the new rates even if they can't be stored; only a restart would lose them.
        _cached = snapshot;
        logger.LogInformation("Fetched exchange rates for {Date}: {Count} currencies", snapshot.Date, snapshot.PerEuro.Count);
        try
        {
            await StoreAsync(snapshot);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not store the exchange rates for {Date}", snapshot.Date);
        }
    }

    private async Task<Snapshot?> LoadStoredAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var rows = await db.ExchangeRates.AsNoTracking().ToListAsync(cancellationToken);
            if (rows.Count == 0) return null;
            return new Snapshot(
                rows.Max(r => r.Date),
                rows.Min(r => r.FetchedAt),
                rows.ToDictionary(r => r.Currency, r => r.PerEuro));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Could not load the stored exchange rates");
            return null;
        }
    }

    // Replaces the stored rates in one transaction, so a failure keeps the previous day's set whole.
    private async Task StoreAsync(Snapshot snapshot)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        await using var transaction = await db.Database.BeginTransactionAsync();
        await db.ExchangeRates.ExecuteDeleteAsync();
        db.ExchangeRates.AddRange(snapshot.PerEuro.Select(r => new ExchangeRate
        {
            Currency = r.Key,
            PerEuro = r.Value,
            Date = snapshot.Date,
            FetchedAt = snapshot.FetchedAt,
        }));
        await db.SaveChangesAsync();
        await transaction.CommitAsync();
    }

    private static ExchangeRatesDto ToDto(Snapshot? snapshot)
    {
        var rates = new SortedDictionary<string, decimal>(StringComparer.Ordinal) { [Euro] = 1m };
        foreach (var (currency, perEuro) in snapshot?.PerEuro ?? new Dictionary<string, decimal>())
            rates[currency] = perEuro;
        return new ExchangeRatesDto(Euro, snapshot?.Date, rates);
    }

    private sealed record Snapshot(DateOnly Date, DateTimeOffset FetchedAt, IReadOnlyDictionary<string, decimal> PerEuro);
}
