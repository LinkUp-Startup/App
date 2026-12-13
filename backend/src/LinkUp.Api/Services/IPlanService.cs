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
    /// The same, for a person whose ratings (#340) say what they like. Implementations that don't use taste, like the
    /// sample planner, can leave this as it is.
    /// </summary>
    Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
        CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, candidates, cancellationToken);
}
