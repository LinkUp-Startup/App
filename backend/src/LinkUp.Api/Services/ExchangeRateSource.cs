using System.Text.Json.Serialization;

namespace LinkUp.Api.Services;

/// <summary>Today's rates from the source, per euro. Throws when the source can't be reached or answers nonsense.</summary>
public interface IExchangeRateSource
{
    Task<FetchedRates> FetchAsync(CancellationToken cancellationToken);
}

/// <param name="Date">The day the source published the rates.</param>
/// <param name="PerEuro">How much of each currency one euro buys, keyed by ISO 4217 code. Euro itself not included.</param>
public sealed record FetchedRates(DateOnly Date, IReadOnlyDictionary<string, decimal> PerEuro);

/// <summary>Frankfurter (frankfurter.dev): the European Central Bank's reference rates, free and without a key.</summary>
public sealed class FrankfurterRateSource(HttpClient http) : IExchangeRateSource
{
    public async Task<FetchedRates> FetchAsync(CancellationToken cancellationToken)
    {
        var response = await http.GetFromJsonAsync<FrankfurterResponse>("latest?base=EUR", cancellationToken)
            ?? throw new InvalidDataException("The exchange-rate source returned an empty body.");

        if (response.Base != "EUR")
            throw new InvalidDataException($"Expected rates per EUR, got per {response.Base}.");
        if (response.Rates is not { Count: > 0 })
            throw new InvalidDataException("The exchange-rate source returned no rates.");
        if (response.Rates.FirstOrDefault(r => r.Value <= 0 || r.Key.Length != 3) is { Key: not null } bad)
            throw new InvalidDataException($"The exchange-rate source returned an invalid rate: {bad.Key} = {bad.Value}.");

        return new FetchedRates(response.Date, response.Rates);
    }

    private sealed record FrankfurterResponse(
        [property: JsonPropertyName("base")] string Base,
        [property: JsonPropertyName("date")] DateOnly Date,
        [property: JsonPropertyName("rates")] Dictionary<string, decimal>? Rates);
}
