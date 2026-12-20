using System.Text.Json;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Planning;
using LinkUp.Api.Services;
using Microsoft.Extensions.Options;
using static LinkUp.Api.Tests.PlanTestData;

namespace LinkUp.Api.Tests;

/// <summary>What a person's ratings do to their plans (#340): the taste profile, the candidates and the prompt.</summary>
public sealed class TasteTests
{
    private static readonly DateTimeOffset Day = new(2026, 12, 1, 12, 0, 0, TimeSpan.Zero);

    private static RatedVenue Rated(int venueId, VenueCategory category, bool liked, int daysAgo = 0) =>
        new(venueId, category, liked, Day.AddDays(-daysAgo));

    public sealed class Profile
    {
        [Fact]
        public void Without_ratings_the_profile_is_empty()
        {
            Assert.True(TasteProfile.From([]).IsEmpty);
            Assert.True(TasteProfile.Empty.IsEmpty);
        }

        [Fact]
        public void Remembers_the_liked_and_disliked_venues()
        {
            var taste = TasteProfile.From(
            [
                Rated(1, VenueCategory.Bar, liked: true),
                Rated(2, VenueCategory.Pub, liked: false),
            ]);

            Assert.Equal([1], taste.LikedVenueIds);
            Assert.Equal([2], taste.DislikedVenueIds);
        }

        [Fact]
        public void The_latest_rating_of_a_venue_counts_once()
        {
            var taste = TasteProfile.From(
            [
                Rated(1, VenueCategory.Bar, liked: false, daysAgo: 30),
                Rated(1, VenueCategory.Bar, liked: true, daysAgo: 2),
                Rated(1, VenueCategory.Bar, liked: false, daysAgo: 60),
            ]);

            Assert.Equal([1], taste.LikedVenueIds);
            Assert.Empty(taste.DislikedVenueIds);
            Assert.Equal([VenueCategory.Bar], taste.LikedCategories);
        }

        [Fact]
        public void A_category_is_liked_when_it_has_more_likes_than_dislikes()
        {
            var taste = TasteProfile.From(
            [
                Rated(1, VenueCategory.Bar, true), Rated(2, VenueCategory.Bar, true), Rated(3, VenueCategory.Bar, false),
                Rated(4, VenueCategory.Pub, true), Rated(5, VenueCategory.Pub, false),
            ]);

            Assert.Equal([VenueCategory.Bar], taste.LikedCategories);
            Assert.Empty(taste.DislikedCategories); // pub is level
        }

        [Fact]
        public void One_dislike_does_not_make_a_category_disliked_but_two_do()
        {
            var one = TasteProfile.From([Rated(1, VenueCategory.Nightclub, false)]);
            var two = TasteProfile.From([Rated(1, VenueCategory.Nightclub, false), Rated(2, VenueCategory.Nightclub, false)]);

            Assert.Empty(one.DislikedCategories);
            Assert.Equal([VenueCategory.Nightclub], two.DislikedCategories);
            Assert.Equal([1], one.DislikedVenueIds); // the venue itself is still disliked
        }

        [Fact]
        public void A_category_with_more_dislikes_than_likes_is_disliked()
        {
            var taste = TasteProfile.From(
            [
                Rated(1, VenueCategory.Restaurant, false), Rated(2, VenueCategory.Restaurant, false),
                Rated(3, VenueCategory.Restaurant, true),
            ]);

            Assert.Equal([VenueCategory.Restaurant], taste.DislikedCategories);
            Assert.Empty(taste.LikedCategories);
        }
    }

    public sealed class DislikedVenues
    {
        private static readonly IReadOnlyList<Venue> Five = [Venue(1), Venue(2), Venue(3), Venue(4), Venue(5)];

        private static TasteProfile Disliking(params int[] ids) =>
            TasteProfile.From(ids.Select(id => Rated(id, VenueCategory.Bar, liked: false)));

        [Fact]
        public void Disliked_venues_are_left_out()
        {
            var kept = Disliking(2, 4).WithoutDisliked(Five, minimum: 2);

            Assert.Equal([1, 3, 5], kept.Select(v => v.Id));
        }

        [Fact]
        public void Without_a_disliked_candidate_the_list_is_returned_unchanged()
        {
            Assert.Same(Five, Disliking(99).WithoutDisliked(Five, minimum: 2));
            Assert.Same(Five, TasteProfile.Empty.WithoutDisliked(Five, minimum: 2));
        }

        [Fact]
        public void Never_leaves_fewer_than_the_minimum()
        {
            // 4 of 5 disliked, 2 needed: the one liked venue plus the first disliked one stay, in the original order.
            var kept = Disliking(1, 2, 3, 4).WithoutDisliked(Five, minimum: 2);

            Assert.Equal([1, 5], kept.Select(v => v.Id));
        }

        [Fact]
        public void Keeps_what_it_has_when_every_venue_is_disliked()
        {
            var kept = Disliking(1, 2, 3, 4, 5).WithoutDisliked(Five, minimum: 3);

            Assert.Equal([1, 2, 3], kept.Select(v => v.Id));
        }
    }

    public sealed class Selection
    {
        [Fact]
        public void Liked_venues_are_picked_more_often()
        {
            var candidates = Enumerable.Range(1, 40).Select(id => Venue(id)).ToList();
            var taste = TasteProfile.From(Enumerable.Range(1, 10).Select(id => Rated(id, VenueCategory.Bar, liked: true)));
            var random = new Random(7);
            var likedPicks = 0;
            var otherPicks = 0;

            for (var round = 0; round < 400; round++)
            {
                var picked = CandidateSelector.Select(candidates, [Activity.Drinks], 10, random, taste);
                likedPicks += picked.Count(v => v.Id <= 10);
                otherPicks += picked.Count(v => v.Id > 10);
            }

            // 10 liked of 40 venues: 25 % of the picks without taste, clearly more with it, and the rest still turns up.
            var share = likedPicks / (double)(likedPicks + otherPicks);
            Assert.InRange(share, 0.45, 0.8);
            Assert.True(otherPicks > 0);
        }

        [Fact]
        public void Without_liked_venues_the_selection_is_the_same_as_without_taste()
        {
            var candidates = Enumerable.Range(1, 40).Select(id => Venue(id)).ToList();
            var disliking = TasteProfile.From([Rated(1, VenueCategory.Bar, liked: false)]);

            var plain = CandidateSelector.Select(candidates, [Activity.Drinks], 10, new Random(3));
            var withTaste = CandidateSelector.Select(candidates, [Activity.Drinks], 10, new Random(3), disliking);

            Assert.Equal(plain.Select(v => v.Id), withTaste.Select(v => v.Id));
        }
    }

    public sealed class Prompt
    {
        [Fact]
        public void The_instructions_are_the_same_for_everyone_and_explain_taste()
        {
            Assert.Equal("plans-v7", PlanPrompt.Version);
            Assert.Contains("11. `taste`", PlanPrompt.Instructions);
            Assert.Contains("likedVenueIds", PlanPrompt.Instructions);
            Assert.Contains("dislikedCategories", PlanPrompt.Instructions);
        }

        [Fact]
        public void Taste_goes_in_as_input_with_only_the_venues_the_ai_can_pick()
        {
            var taste = TasteProfile.From(
            [
                Rated(1, VenueCategory.Bar, true), Rated(2, VenueCategory.Bar, true),
                Rated(3, VenueCategory.Nightclub, false), Rated(4, VenueCategory.Nightclub, false),
                Rated(99, VenueCategory.Pub, true), // not among the candidates
            ]);

            using var input = JsonDocument.Parse(PlanPrompt.BuildInput(
                Preferences(), [Venue(1), Venue(3), Venue(5)], taste));
            var block = input.RootElement.GetProperty("taste");

            Assert.Equal([1], block.GetProperty("likedVenueIds").EnumerateArray().Select(e => e.GetInt32()));
            Assert.Equal([3], block.GetProperty("dislikedVenueIds").EnumerateArray().Select(e => e.GetInt32()));
            Assert.Equal(["bar", "pub"], block.GetProperty("likedCategories").EnumerateArray().Select(e => e.GetString()));
            Assert.Equal(["nightclub"], block.GetProperty("dislikedCategories").EnumerateArray().Select(e => e.GetString()));
        }

        [Fact]
        public void Empty_parts_of_taste_are_left_out()
        {
            var taste = TasteProfile.From([Rated(1, VenueCategory.Bar, true)]);

            using var input = JsonDocument.Parse(PlanPrompt.BuildInput(Preferences(), [Venue(1)], taste));
            var block = input.RootElement.GetProperty("taste");

            Assert.True(block.TryGetProperty("likedVenueIds", out _));
            Assert.False(block.TryGetProperty("dislikedVenueIds", out _));
            Assert.False(block.TryGetProperty("dislikedCategories", out _));
        }

        [Fact]
        public void No_taste_block_without_ratings_or_without_ratings_that_concern_the_venues()
        {
            var elsewhere = TasteProfile.From([Rated(99, VenueCategory.Bar, true)]);

            foreach (var taste in new TasteProfile?[] { null, TasteProfile.Empty })
            {
                using var input = JsonDocument.Parse(PlanPrompt.BuildInput(Preferences(), [Venue(1)], taste));
                Assert.False(input.RootElement.TryGetProperty("taste", out _));
            }

            // A liked venue that is not a candidate still says the person likes bars.
            using var other = JsonDocument.Parse(PlanPrompt.BuildInput(Preferences(), [Venue(1)], elsewhere));
            Assert.False(other.RootElement.GetProperty("taste").TryGetProperty("likedVenueIds", out _));
            Assert.True(other.RootElement.GetProperty("taste").TryGetProperty("likedCategories", out _));
        }
    }

    public sealed class Generator
    {
        private sealed class FakeFilter(IReadOnlyList<Venue> venues) : IVenueFilteringService
        {
            public Task<IReadOnlyList<Venue>> FilterAsync(NightPreferencesDto preferences, CancellationToken cancellationToken) =>
                Task.FromResult(venues);

            public Task<IReadOnlyList<Venue>> FilterAsync(
                NightPreferencesDto preferences, double startLatitude, double startLongitude,
                CancellationToken cancellationToken) => Task.FromResult(venues);
        }

        private sealed class RecordingPlanService : IPlanService
        {
            public IReadOnlyList<Venue>? Candidates { get; private set; }

            public TasteProfile? Taste { get; private set; }

            public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
                NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, CancellationToken cancellationToken) =>
                GeneratePlansAsync(preferences, candidates, null, null, cancellationToken);

            public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
                NightPreferencesDto preferences, IReadOnlyList<Venue> candidates, TasteProfile? taste,
                OutdoorAvailability? outdoor, CancellationToken cancellationToken)
            {
                Candidates = candidates;
                Taste = taste;
                return Task.FromResult<IReadOnlyList<PlanDto>>([]);
            }
        }

        private static (PlanGenerator Generator, RecordingPlanService Plans) Create(params Venue[] venues)
        {
            var plans = new RecordingPlanService();
            var generator = new PlanGenerator(
                plans, new FakeFilter(venues), new PlanCostService(),
                Microsoft.Extensions.Options.Options.Create(new PlanGenerationOptions { MinimumCandidateCount = 2 }), new TestForecast());
            return (generator, plans);
        }

        private static TasteProfile Disliking(params int[] ids) =>
            TasteProfile.From(ids.Select(id => Rated(id, VenueCategory.Bar, liked: false)));

        [Fact]
        public async Task Disliked_venues_do_not_reach_the_plan_service()
        {
            var (generator, plans) = Create(Venue(1), Venue(2), Venue(3), Venue(4));
            var taste = Disliking(2);

            await generator.GenerateAsync(Preferences(), taste, CancellationToken.None);

            Assert.Equal([1, 3, 4], plans.Candidates!.Select(v => v.Id));
            Assert.Same(taste, plans.Taste);
        }

        [Fact]
        public async Task Keeps_the_minimum_even_when_every_venue_was_disliked()
        {
            var (generator, plans) = Create(Venue(1), Venue(2), Venue(3));

            var result = await generator.GenerateAsync(Preferences(), Disliking(1, 2, 3), CancellationToken.None);

            Assert.IsType<PlanGenerationResult.Generated>(result);
            Assert.Equal([1, 2], plans.Candidates!.Select(v => v.Id));
        }

        [Fact]
        public async Task A_dislike_never_turns_a_request_with_enough_venues_into_a_422()
        {
            var (generator, _) = Create(Venue(1), Venue(2));

            var result = await generator.GenerateAsync(Preferences(), Disliking(1), CancellationToken.None);

            Assert.IsType<PlanGenerationResult.Generated>(result);
        }

        [Fact]
        public async Task Without_taste_every_venue_is_passed_on_as_before()
        {
            var (generator, plans) = Create(Venue(1), Venue(2), Venue(3));

            await generator.GenerateAsync(Preferences(), CancellationToken.None);

            Assert.Equal([1, 2, 3], plans.Candidates!.Select(v => v.Id));
            Assert.Null(plans.Taste);
        }
    }
}
