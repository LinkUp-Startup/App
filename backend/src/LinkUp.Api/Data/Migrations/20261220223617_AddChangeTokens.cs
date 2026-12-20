using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace LinkUp.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddChangeTokens : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateOnly>(
                name: "ChangeTokensMonth",
                table: "users",
                type: "date",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "ChangeTokensUsed",
                table: "users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddCheckConstraint(
                name: "CK_users_ChangeTokensUsed",
                table: "users",
                sql: "\"ChangeTokensUsed\" >= 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_users_ChangeTokensUsed",
                table: "users");

            migrationBuilder.DropColumn(
                name: "ChangeTokensMonth",
                table: "users");

            migrationBuilder.DropColumn(
                name: "ChangeTokensUsed",
                table: "users");
        }
    }
}
