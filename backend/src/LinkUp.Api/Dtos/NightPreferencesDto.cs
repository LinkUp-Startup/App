using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

public enum Activity { Dinner, Drinks, Club, Concert, Cinema, Games, Outdoor }

public enum Transport { Walking, Bike, Car, PublicTransport, Taxi }

/// <summary>A point on the map in WGS 84 degrees, as phones report it.</summary>
public sealed record GeoPointDto(
    [property: JsonRequired] [Range(-90, 90)] double Latitude,
    [property: JsonRequired] [Range(-180, 180)] double Longitude);

/// <summary>Where a premium user wants to be: inside, or outside (a terrace).</summary>
public enum SettingFilter { Indoor, Outdoor }

/// <summary>
/// Advanced filters for premium users (#302, #304). Every plan only uses venues that are known to match: a venue
/// whose detail is unknown is left out. The diet filters only apply to places where you eat (restaurants, cafés,
/// bakeries, ice cream shops), so bars, clubs and museums aren't excluded for having no menu. See
/// docs/advanced-filters.md.
/// </summary>
/// <param name="MaxPriceLevel">1 (cheap) to 4 (expensive): leave out venues above this price level.</param>
/// <param name="Setting">Indoor: venues with an inside. Outdoor: venues with an outside (a terrace).</param>
public sealed record AdvancedFiltersDto(
    [Range(1, 4)] int? MaxPriceLevel = null,
    SettingFilter? Setting = null,
    bool Vegetarian = false,
    bool Vegan = false,
    bool GlutenFree = false,
    bool WheelchairAccessible = false)
{
    /// <summary>False when every filter is off, which is the same as sending no filters.</summary>
    public bool HasAny() =>
        MaxPriceLevel is not null || Setting is not null || Vegetarian || Vegan || GlutenFree || WheelchairAccessible;
}

/// <summary>What the user wants from their night. Sent by the app's preference form.</summary>
/// <remarks>
/// Limits mirror the app's form (<c>Limits</c> in app/src/features/preferences/form.ts); keep both in sync.
/// Numeric and time fields are [JsonRequired] so a request that leaves them out gets a 400 instead of
/// silently defaulting to 0 (under-posting). Invalid requests return 400 with a ValidationProblemDetails
/// body listing the errors per field.
/// </remarks>
public sealed record NightPreferencesDto(
    [property: JsonRequired] [Range(typeof(decimal), PreferenceRules.MinBudget, PreferenceRules.MaxBudget)] decimal BudgetPerPerson,
    [property: JsonRequired] [Range(PreferenceRules.MinGroupSize, PreferenceRules.MaxGroupSize)] int GroupSize,
    [MinLength(1, ErrorMessage = "Pick at least one activity.")] IReadOnlyList<Activity> Activities,
    [property: JsonRequired] DateTimeOffset StartTime,
    [property: JsonRequired] DateTimeOffset EndTime,
    [property: JsonRequired] [Range(PreferenceRules.MinDistanceKm, PreferenceRules.MaxDistanceKm)] double MaxDistanceKm,
    [MinLength(1, ErrorMessage = "Pick at least one way to get around.")] IReadOnlyList<Transport> Transport,
    [MaxLength(500)] string? Notes = null,
    // Where the group starts (#53). When set, venues further than MaxDistanceKm from it are left out.
    GeoPointDto? StartLocation = null,
    // Premium only (#304): a request with an active filter needs a premium account (401 without login, 403 free).
    AdvancedFiltersDto? Filters = null) : IValidatableObject
{
    public static readonly TimeSpan MinDuration = TimeSpan.FromHours(1);
    public static readonly TimeSpan MaxDuration = TimeSpan.FromHours(12);

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        var duration = EndTime - StartTime;
        if (duration < MinDuration)
            yield return new ValidationResult(
                $"The end time must be at least {MinDuration.TotalHours:0} hour after the start time.", [nameof(EndTime)]);
        else if (duration > MaxDuration)
            yield return new ValidationResult(
                $"A night can be at most {MaxDuration.TotalHours:0} hours.", [nameof(EndTime)]);

        foreach (var error in PreferenceRules.ValidateSelections(Activities, Transport))
            yield return error;
    }
}
