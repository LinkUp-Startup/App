namespace LinkUp.Api.Data.Entities;

/// <summary>
/// The last exchange rates fetched (#316), one row per currency. Stored so a restart while the rate source is down
/// still has rates. Prices stay stored in euros; these only convert them for display.
/// </summary>
public sealed class ExchangeRate
{
    /// <summary>ISO 4217 code, e.g. "USD".</summary>
    public string Currency { get; set; } = "";

    /// <summary>How much of this currency one euro buys.</summary>
    public decimal PerEuro { get; set; }

    /// <summary>The day the source published the rate (the European Central Bank's working day).</summary>
    public DateOnly Date { get; set; }

    /// <summary>When the server fetched it.</summary>
    public DateTimeOffset FetchedAt { get; set; }
}
