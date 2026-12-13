namespace LinkUp.Api.Data.Entities;

// A user's like or dislike of one stop of a plan they saved, given the day after the night (#338). It is what the
// planner learns from (#340): "this person liked this venue".
//
// A user has at most one rating per stop and can change it. Rating the same venue on another night is another row;
// the latest one counts when the ratings are used.
public sealed class StopRating
{
    public Guid UserId { get; set; }

    // The plan's id as the app knows it (Plan.SourcePlanId, the id in /api/saved-plans/{id}). Deliberately not a
    // foreign key to the plan: saving a plan again replaces its row, and deleting a saved plan must not delete what
    // the user told us about the places.
    public Guid SourcePlanId { get; set; }

    // 0-based order of the stop within its plan, as PlanItem.Position
    public int Position { get; set; }

    // The venue of that stop when it was rated. Kept here so the rating still says something about the place after
    // the plan is gone. The API takes it from the saved plan, never from the request.
    public int VenueId { get; set; }

    // True for a thumbs up, false for a thumbs down. A stop that wasn't rated has no row.
    public bool Liked { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    // When the rating was last changed. The same as CreatedAt until it is.
    public DateTimeOffset UpdatedAt { get; set; }
}
