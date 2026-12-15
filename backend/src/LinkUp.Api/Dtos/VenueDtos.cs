using LinkUp.Api.Data.Entities;

namespace LinkUp.Api.Dtos;

// Venue data and derived price estimate (plans use the smaller VenueDto).
public sealed record VenueDetailsDto(
    int Id,
    string Name,
    VenueCategory Category,
    string Address,
    double Latitude,
    double Longitude,
    EntranceType EntranceType,
    decimal? EntranceFee,
    decimal? MinSpend,
    decimal? MaxSpend,
    int? PriceLevel,
    string? Notes,
    IReadOnlyList<string> Tags,
    bool IsActive,
    IReadOnlyList<OpeningHoursDto> OpeningHours,
    decimal? EstimatedSpendPerPerson,
    string Currency,
    // Details for the venue screen (#372, data from #303). null = unknown, never a guess.
    VenueSetting? Setting,
    bool? VegetarianOptions,
    bool? VeganOptions,
    bool? GlutenFreeOptions,
    bool? WheelchairAccessible);

// One opening slot. Closes &lt;= Opens means it ends after midnight
public sealed record OpeningHoursDto(DayOfWeek Day, TimeOnly Opens, TimeOnly Closes);
