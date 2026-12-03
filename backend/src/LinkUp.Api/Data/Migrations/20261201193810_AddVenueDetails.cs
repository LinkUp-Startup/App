using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LinkUp.Api.Data.Migrations
{
    /// <summary>
    /// Indoor/outdoor, dietary options and wheelchair access on every venue (#303), all nullable: null means no
    /// source states it. Existing venues are filled in here; see docs/venue-details.md for where the values come from.
    /// </summary>
    public partial class AddVenueDetails : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "GlutenFreeOptions",
                table: "Venues",
                type: "boolean",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Setting",
                table: "Venues",
                type: "character varying(32)",
                maxLength: 32,
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "VeganOptions",
                table: "Venues",
                type: "boolean",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "VegetarianOptions",
                table: "Venues",
                type: "boolean",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "WheelchairAccessible",
                table: "Venues",
                type: "boolean",
                nullable: true);

            // Venues already in the database (seeded before #303) get their details here; the seeder only inserts
            // venues a database doesn't have yet. A fresh database has no venues when this runs and gets the same
            // values from the dataset. Generated from lleida_venues.json; a test checks both stay the same.
            migrationBuilder.Sql("""
                UPDATE "Venues" AS v
                SET "Setting" = d.setting, "VegetarianOptions" = d.vegetarian, "VeganOptions" = d.vegan,
                    "GlutenFreeOptions" = d.gluten_free, "WheelchairAccessible" = d.wheelchair
                FROM (VALUES
                    (1, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (2, 'IndoorAndOutdoor', TRUE, FALSE, NULL::boolean, TRUE),
                    (3, 'IndoorAndOutdoor', FALSE, FALSE, NULL::boolean, TRUE),
                    (4, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (5, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (6, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (7, 'Indoor', TRUE, NULL::boolean, TRUE, TRUE),
                    (8, 'IndoorAndOutdoor', TRUE, FALSE, TRUE, TRUE),
                    (9, 'Indoor', TRUE, NULL::boolean, TRUE, TRUE),
                    (10, 'IndoorAndOutdoor', TRUE, FALSE, FALSE, TRUE),
                    (11, 'IndoorAndOutdoor', TRUE, TRUE, NULL::boolean, TRUE),
                    (12, 'IndoorAndOutdoor', TRUE, TRUE, NULL::boolean, TRUE),
                    (13, 'Indoor', TRUE, TRUE, TRUE, TRUE),
                    (14, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (15, 'Indoor', TRUE, TRUE, TRUE, TRUE),
                    (16, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (17, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (18, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, FALSE),
                    (19, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (20, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (21, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (22, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (23, 'Indoor', TRUE, TRUE, TRUE, TRUE),
                    (24, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, NULL::boolean),
                    (25, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (26, 'Indoor', TRUE, TRUE, TRUE, TRUE),
                    (27, 'Indoor', TRUE, NULL::boolean, TRUE, TRUE),
                    (28, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (29, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (30, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (32, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (33, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (34, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (35, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, NULL::boolean),
                    (36, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (37, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (38, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (39, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (40, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (41, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (42, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (43, 'Indoor', TRUE, NULL::boolean, TRUE, TRUE),
                    (44, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (45, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (46, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (47, 'Indoor', TRUE, TRUE, TRUE, TRUE),
                    (48, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (49, 'IndoorAndOutdoor', TRUE, TRUE, TRUE, TRUE),
                    (50, 'IndoorAndOutdoor', TRUE, TRUE, NULL::boolean, TRUE),
                    (52, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, FALSE),
                    (53, 'Indoor', TRUE, FALSE, NULL::boolean, TRUE),
                    (54, 'Indoor', FALSE, FALSE, FALSE, TRUE),
                    (55, 'Indoor', FALSE, FALSE, FALSE, TRUE),
                    (56, 'Indoor', FALSE, FALSE, FALSE, TRUE),
                    (57, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (58, 'Indoor', FALSE, FALSE, FALSE, TRUE),
                    (59, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (60, 'IndoorAndOutdoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (61, 'Indoor', TRUE, NULL::boolean, NULL::boolean, TRUE),
                    (62, 'IndoorAndOutdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (63, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (64, 'IndoorAndOutdoor', TRUE, TRUE, NULL::boolean, TRUE),
                    (65, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, NULL::boolean),
                    (66, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, FALSE),
                    (67, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (68, 'Outdoor', NULL::boolean, NULL::boolean, NULL::boolean, TRUE),
                    (69, 'Indoor', FALSE, FALSE, FALSE, TRUE),
                    (70, 'IndoorAndOutdoor', TRUE, NULL::boolean, TRUE, TRUE),
                    (71, 'Indoor', NULL::boolean, NULL::boolean, NULL::boolean, FALSE)
                ) AS d(id, setting, vegetarian, vegan, gluten_free, wheelchair)
                WHERE v."Id" = d.id;
                """);

            // Closed venues (December 2026): hidden from new plans, kept for plans that already use them.
            migrationBuilder.Sql("""
                UPDATE "Venues" SET "IsActive" = FALSE WHERE "Id" IN (31, 51);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "GlutenFreeOptions",
                table: "Venues");

            migrationBuilder.DropColumn(
                name: "Setting",
                table: "Venues");

            migrationBuilder.DropColumn(
                name: "VeganOptions",
                table: "Venues");

            migrationBuilder.DropColumn(
                name: "VegetarianOptions",
                table: "Venues");

            migrationBuilder.DropColumn(
                name: "WheelchairAccessible",
                table: "Venues");
        }
    }
}
