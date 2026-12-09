namespace LinkUp.Api.Dtos;

/// <summary>
/// Daily exchange rates for showing euro prices in another currency (#316). Prices are always stored in euros:
/// a price in USD is the euro price × <c>Rates["USD"]</c>.
/// </summary>
/// <param name="Base">Always "EUR".</param>
/// <param name="Date">The day the rates were published. Null when the server has never managed to fetch any; then
/// <paramref name="Rates"/> holds only EUR and prices should stay in euros.</param>
/// <param name="Rates">How much of each currency one euro buys, keyed by ISO 4217 code. Always includes EUR = 1.</param>
public sealed record ExchangeRatesDto(string Base, DateOnly? Date, IReadOnlyDictionary<string, decimal> Rates);
