using System.Collections.Frozen;

namespace LinkUp.Api.Services;

/// <summary>
/// The currencies a premium user can see prices in (#317): the euro, in which every price is stored, and the
/// European Central Bank's reference currencies, the ones the exchange-rate source serves (#316).
/// </summary>
public static class Currencies
{
    public const string Euro = "EUR";

    public static readonly FrozenSet<string> Supported = new[]
    {
        Euro,
        "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "GBP", "HKD", "HUF", "IDR", "ILS", "INR", "ISK", "JPY",
        "KRW", "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "RON", "SEK", "SGD", "THB", "TRY", "USD", "ZAR",
    }.ToFrozenSet(StringComparer.Ordinal);
}
