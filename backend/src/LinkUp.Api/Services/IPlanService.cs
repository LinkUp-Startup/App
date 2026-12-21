using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Planning;

namespace LinkUp.Api.Services;

public interface IPlanService
{
    /// <summary>
    /// Combines filtered candidates into fully priced plans within the request's per-person budget.
    /// Every successful implementation must verify costs with IPlanCostService before returning.
    /// </summary>
    /// <exception cref="Ai.AiException">The plans could not be generated.</exception>
    Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken);

    /// <summary>
    /// Combine candidates using the person's ratings and the dry intervals established for this request.
    /// </summary>
    Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
        OutdoorAvailability? outdoor, CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, candidates, cancellationToken);

    /// <summary>
    /// Combine candidates for a person who asked for new plans with a change (#361). A planner that cannot use the
    /// tweak plans as before: the candidates are already narrowed for it.
    /// </summary>
    Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
        OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, candidates, taste, outdoor, cancellationToken);
}
