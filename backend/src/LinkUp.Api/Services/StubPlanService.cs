using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Geo;
using LinkUp.Api.Planning;

namespace LinkUp.Api.Services;

/// <summary>
/// Used when no AI key is configured, so local development works without OpenAI: up to two fully priced,
/// affordable plans. The first spends the whole night at one venue; the second is split in half between two
/// venues when a second one fits the budget too (otherwise it is a single stop as well).
/// </summary>
public sealed class StubPlanService(IPlanCostService costs) : IPlanService
{
    public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, candidates, null, cancellationToken);

    public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
        CancellationToken cancellationToken)
    {
        PlanBudgetValidation.ValidatePreferences(preferences);
        var plans = new List<PlanDto>();
        var used = new HashSet<int>();
        var noSlot = false;
        foreach (var venue in candidates.OrderByDescending(v => CandidateSelector.Weight(v, taste)))
        {
            if (plans.Count == PlanValidator.MinPlans) break;
            if (used.Contains(venue.Id)) continue;
            if (!PlanBudgetValidation.TryEstimate([venue], preferences, costs, out _, out _))
                continue;
            if (venue.IsPromoted && PlanValidator.FitToOpeningHours(venue, preferences.StartTime, preferences.EndTime) is null)
            {
                noSlot = true;
                continue;
            }

            // Only the second plan has two stops, so a night out shows both kinds.
            var stops = new List<Venue> { venue };
            if (plans.Count == 1 && PartnerFor(venue, candidates, used, preferences) is { } partner)
                stops.Add(partner);

            foreach (var stop in stops) used.Add(stop.Id);
            plans.Add(ToPlan(stops, preferences));
        }

        if (plans.Count == 0 && noSlot)
            throw new PlanGenerationException("No affordable venue was open long enough for a visit.");
        if (plans.Count == 0)
            throw new PlanBudgetException(
                "No fully priced plan could be generated within your budget. Try different activities or a higher budget.");

        return Task.FromResult<IReadOnlyList<PlanDto>>(plans);
    }

    /// <summary>A second venue for the night that fits the budget together with the first, preferably of another kind.</summary>
    private Venue? PartnerFor(
        Venue first, IReadOnlyList<Venue> candidates, HashSet<int> used, NightPreferencesDto preferences)
    {
        var middle = preferences.StartTime + (preferences.EndTime - preferences.StartTime) / 2;
        var firstFits = PlanValidator.FitToOpeningHours(first, preferences.StartTime, middle) is not null;
        var others = candidates.Where(c => c.Id != first.Id && !used.Contains(c.Id))
            .Where(c => !first.IsPromoted || !c.IsPromoted)
            .Where(c => (!first.IsPromoted && !c.IsPromoted) ||
                (firstFits && PlanValidator.FitToOpeningHours(c, middle, preferences.EndTime) is not null));
        return others.OrderBy(c => c.Category == first.Category)
            .FirstOrDefault(c => PlanBudgetValidation.TryEstimate([first, c], preferences, costs, out _, out _));
    }

    private PlanDto ToPlan(IReadOnlyList<Venue> stops, NightPreferencesDto preferences)
    {
        PlanBudgetValidation.TryEstimate(stops, preferences, costs, out var estimate, out _);
        // The night is shared equally by the stops, one after the other.
        var slot = (preferences.EndTime - preferences.StartTime) / stops.Count;
        var hasPromotion = stops.Any(v => v.IsPromoted);
        var items = new List<PlanItemDto>();
        // The first leg starts at the group's start point; without one the first stop has no leg.
        var from = preferences.StartLocation is { } start ? (start.Latitude, start.Longitude) : ((double, double)?)null;
        foreach (var venue in stops)
        {
            var distance = from is var (latitude, longitude)
                ? Math.Round(GeoDistance.HaversineKm(latitude, longitude, venue.Latitude, venue.Longitude), 2)
                : 0;
            var startTime = preferences.StartTime + slot * items.Count;
            var endTime = items.Count == stops.Count - 1 ? preferences.EndTime : startTime + slot;
            if (hasPromotion)
            {
                var open = PlanValidator.FitToOpeningHours(venue, startTime, endTime)!.Value;
                startTime = open.Start.ToOffset(startTime.Offset);
                endTime = open.End.ToOffset(endTime.Offset);
            }
            items.Add(new PlanItemDto(
                PlanValidator.ToVenueDto(venue, preferences), startTime, endTime,
                estimate.ItemCostsPerPerson[items.Count]!.Value,
                distance));
            from = (venue.Latitude, venue.Longitude);
        }

        return new PlanDto(
            Guid.NewGuid().ToString(),
            stops.Count == 1
                ? $"Night at {stops[0].Name}"
                : $"{stops[0].Name} then {stops[1].Name}",
            "Sample plan: no AI key is configured on the API.",
            items,
            estimate.EstimatedCostPerPerson,
            estimate.TotalEstimatedCost,
            Math.Round(items.Sum(i => i.DistanceKm), 2));
    }
}
