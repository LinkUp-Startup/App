using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LinkUp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddWalkingLegs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "WalkingLegs",
                columns: table => new
                {
                    FromVenueId = table.Column<int>(type: "integer", nullable: false),
                    ToVenueId = table.Column<int>(type: "integer", nullable: false),
                    Signature = table.Column<string>(type: "character varying(80)", maxLength: 80, nullable: false),
                    DistanceMeters = table.Column<int>(type: "integer", nullable: false),
                    DurationSeconds = table.Column<int>(type: "integer", nullable: false),
                    EncodedPolyline = table.Column<string>(type: "text", nullable: false),
                    FetchedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false, defaultValueSql: "now()")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WalkingLegs", x => new { x.FromVenueId, x.ToVenueId });
                    table.CheckConstraint("CK_WalkingLegs_Distance", "\"DistanceMeters\" >= 0");
                    table.CheckConstraint("CK_WalkingLegs_Duration", "\"DurationSeconds\" >= 0");
                    table.ForeignKey(
                        name: "FK_WalkingLegs_Venues_FromVenueId",
                        column: x => x.FromVenueId,
                        principalTable: "Venues",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_WalkingLegs_Venues_ToVenueId",
                        column: x => x.ToVenueId,
                        principalTable: "Venues",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_WalkingLegs_FetchedAt",
                table: "WalkingLegs",
                column: "FetchedAt");

            migrationBuilder.CreateIndex(
                name: "IX_WalkingLegs_ToVenueId",
                table: "WalkingLegs",
                column: "ToVenueId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "WalkingLegs");
        }
    }
}
