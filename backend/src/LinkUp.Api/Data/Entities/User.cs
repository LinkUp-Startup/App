using LinkUp.Api.Dtos;

namespace LinkUp.Api.Data.Entities;

public sealed class User
{
    public Guid Id { get; set; }

    /// <summary>Stored lowercase and unique; used to log in.</summary>
    public required string Email { get; set; }

    /// <summary>Output of the password hasher, never the plain password.</summary>
    public required string PasswordHash { get; set; }

    public required string DisplayName { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>Optional per-person budget in EUR. Zero means free; null means unspecified.</summary>
    public decimal? DefaultBudgetPerPerson { get; set; }

    public int? DefaultGroupSize { get; set; }

    /// <summary>Optional maximum distance in kilometres, as in NightPreferencesDto.</summary>
    public double? DefaultMaxDistanceKm { get; set; }

    /// <summary>Null or empty means no saved selections. Uses the planning transport modes.</summary>
    public Transport[]? DefaultTransport { get; set; }

    /// <summary>Planning activities, mapped to venue categories by VenueFilteringService.</summary>
    public Activity[]? DefaultActivities { get; set; }

    /// <summary>Premium until this moment; null or in the past means the free plan.</summary>
    public DateTimeOffset? PremiumUntil { get; set; }

    /// <summary>
    /// ISO 4217 code the app shows prices in (#317); null means euros. Only premium can set another one; it is kept
    /// when premium runs out, but the app then shows euros again. Prices themselves are always stored in euros.
    /// </summary>
    public string? Currency { get; set; }

    /// <summary>Change tokens spent in <see cref="ChangeTokensMonth"/> (#449). See ChangeTokens.</summary>
    public int ChangeTokensUsed { get; set; }

    /// <summary>The first day of the Lleida month <see cref="ChangeTokensUsed"/> counts for; null before the first change.</summary>
    public DateOnly? ChangeTokensMonth { get; set; }
}
