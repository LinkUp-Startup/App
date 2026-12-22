using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LinkUp.Api.Data.Migrations
{
    /// <summary>
    /// Moves 13 venues to their checked positions (docs/venue-coordinates.md). The seeder only adds venues a
    /// database doesn't have, so the ones already there are moved here. A fresh database has no venues when this runs
    /// and is seeded with the new positions. Down puts the old positions back. Stored walking routes need nothing: they
    /// remember the positions they were asked for and are looked up again when a venue moved.
    /// </summary>
    public partial class MoveVenuesToVerifiedCoordinates : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // lleida_venues_v2.json; a test checks both stay the same.
            migrationBuilder.Sql("""
                UPDATE "Venues" AS v
                SET "Latitude" = d.latitude, "Longitude" = d.longitude
                FROM (VALUES
                    (6, 41.626392::double precision, 0.62149::double precision),
                    (12, 41.615094::double precision, 0.617129::double precision),
                    (18, 41.621082::double precision, 0.618464::double precision),
                    (27, 41.619867::double precision, 0.636966::double precision),
                    (41, 41.611237::double precision, 0.629686::double precision),
                    (43, 41.618442::double precision, 0.619047::double precision),
                    (48, 41.619963::double precision, 0.618591::double precision),
                    (49, 41.619057::double precision, 0.620882::double precision),
                    (50, 41.610911::double precision, 0.661868::double precision),
                    (52, 41.61912::double precision, 0.620809::double precision),
                    (54, 41.613305::double precision, 0.632773::double precision),
                    (57, 41.607464::double precision, 0.627698::double precision),
                    (62, 41.616026::double precision, 0.621374::double precision)
                ) AS d(id, latitude, longitude)
                WHERE v."Id" = d.id;
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // The positions of lleida_venues.json.
            migrationBuilder.Sql("""
                UPDATE "Venues" AS v
                SET "Latitude" = d.latitude, "Longitude" = d.longitude
                FROM (VALUES
                    (6, 41.6261973::double precision, 0.6226535::double precision),
                    (12, 41.615::double precision, 0.618::double precision),
                    (18, 41.6178::double precision, 0.6224::double precision),
                    (27, 41.6203104::double precision, 0.6377158::double precision),
                    (41, 41.6164::double precision, 0.6234::double precision),
                    (43, 41.619::double precision, 0.62::double precision),
                    (48, 41.6175::double precision, 0.6215::double precision),
                    (49, 41.619::double precision, 0.6205::double precision),
                    (50, 41.611228::double precision, 0.661836::double precision),
                    (52, 41.618::double precision, 0.627::double precision),
                    (54, 41.6072::double precision, 0.6237::double precision),
                    (57, 41.6159::double precision, 0.62::double precision),
                    (62, 41.6173::double precision, 0.6252::double precision)
                ) AS d(id, latitude, longitude)
                WHERE v."Id" = d.id;
                """);
        }
    }
}
