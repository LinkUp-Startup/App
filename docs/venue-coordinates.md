# Venue coordinates

`lleida_venues_v2.json` is the venue dataset the API uses. It is the same as `lleida_venues.json` except for the
positions of 13 venues, some of which were more than 1 km from their address. A wrong position puts the pin and the
walking route in the wrong place, and the photo lookup rejects the venue (see [venue-photos.md](venue-photos.md)).
The old file is kept as it was, for reference and for reverting.

## How the positions were checked (22 December 2026)

1. Every address was looked up in [CartoCiudad](https://www.cartociudad.es), the official Spanish geocoder
   (CC BY 4.0, Instituto Geográfico Nacional).
2. Addresses and venue names were also looked up in OpenStreetMap (ODbL).
3. Every final position was compared with Google Maps: all 71 are within 30 m. No Google coordinate is stored,
   its terms don't allow that.

A position was changed only when it was more than 30 m off and two sources agreed on where it should be.

## Changed

| Id | Venue | Moved | New position from |
| --- | --- | --- | --- |
| 6 | Pub Legend | 99 m | OpenStreetMap (the mapped bar) |
| 12 | Nonna Nap | 73 m | CartoCiudad (street number) |
| 18 | Blackberry | 490 m | CartoCiudad (street number) |
| 27 | La Huerta | 79 m | CartoCiudad (street number) |
| 41 | D'e & Tapas | 776 m | CartoCiudad (street number) |
| 43 | Sibuya Urban Sushi Bar | 101 m | CartoCiudad (street number) |
| 48 | La Tagliatella | 365 m | CartoCiudad (street number) |
| 49 | L'Arrosseria x No Rules | 32 m | CartoCiudad (street number) |
| 50 | Brasa d'Or | 35 m | CartoCiudad (street number) |
| 52 | Traganits | 529 m | CartoCiudad (street number) |
| 54 | Museu de l'Automoció Roda Roda | 1015 m | CartoCiudad (street number) |
| 57 | Sisè | 1136 m | CartoCiudad (street number) |
| 62 | DiVino | 348 m | CartoCiudad (street number) |

## Unchanged

| Id | Venue | Check |
| --- | --- | --- |
| 1 | Louisiana American Tavern | 3 m from the street number |
| 2 | On The Rocks | 17 m from the street number |
| 3 | UAI Brasil | 5 m from the street number |
| 4 | Flow | 3 m from the street number |
| 5 | Glass Go | 5 m from the street number |
| 7 | Zeke | 9 m from the street number |
| 8 | La Casa Itàlia | 12 m from the street number |
| 9 | Kimo | 2 m from the street number |
| 10 | Bar Roma | 14 m from the street number |
| 11 | Vibra Street Food | 3 m from the street number |
| 13 | Macao | 5 m from the street number |
| 14 | Appelwoi | 4 m from the street number |
| 15 | Summum | 2 m from the street number |
| 16 | Alma & Co. | 6 m from the street number |
| 17 | La Velvet | 7 m from the street number |
| 19 | Vinicia | 8 m from the street number |
| 20 | Lo Santi | 6 m from the street number |
| 21 | El Agave Azul | 14 m from the street number |
| 22 | Teresa Carles | 8 m from the street number |
| 23 | Ferreruela | 8 m from the street number |
| 24 | Sunrise Cafe | 7 m from the street number |
| 25 | Central Pa | 5 m from the street number |
| 26 | Hoppers | checked against OpenStreetMap or Google Maps, see below |
| 28 | Delsams De.Cafè | 8 m from the street number |
| 29 | Siena | 19 m from the street number |
| 30 | Carme | 12 m from the street number |
| 31 | Una Bola de Farggi | 3 m from the street number |
| 32 | 2 plats la plaça | checked against OpenStreetMap or Google Maps, see below |
| 33 | Milando Food | 5 m from the street number |
| 34 | La Casa del Vermut | 7 m from the street number |
| 35 | Pasteleria Bomboneria Celeste | 1 m from the street number |
| 36 | Xiribiri | 8 m from the street number |
| 37 | Bar Elena | 5 m from the street number |
| 38 | Cafè y més | 5 m from the street number |
| 39 | Coffee Spoon | 21 m from the street number |
| 40 | La Piemontesa | 21 m from the street number |
| 42 | DeLocos | 3 m from the street number |
| 44 | Bokoto | 4 m from the street number |
| 45 | Kyoka | 5 m from the street number |
| 46 | Cantamanyanes | 9 m from the street number |
| 47 | Aimia | 17 m from the street number |
| 51 | G-Bar Lleida | 17 m from the street number |
| 53 | Saroa | 7 m from the street number |
| 55 | Casa dels Gegants | 7 m from the street number |
| 56 | Public Library of Lleida | checked against OpenStreetMap or Google Maps, see below |
| 58 | Mercat del Pla | checked against OpenStreetMap or Google Maps, see below |
| 59 | L'indret | 5 m from the street number |
| 60 | Cattleya taberna gastronómica | checked against OpenStreetMap or Google Maps, see below |
| 61 | Mírage by Garden | 4 m from the street number |
| 63 | TAVO'S pub karaoke | 11 m from the street number |
| 64 | Pecaditos | 6 m from the street number |
| 65 | Barro the club | 9 m from the street number |
| 66 | La Boîte | 2 m from the street number |
| 67 | Manolita | checked against OpenStreetMap or Google Maps, see below |
| 68 | Biloba | checked against OpenStreetMap or Google Maps, see below |
| 69 | Museu Morera | 16 m from the street number |
| 70 | Abat | 5 m from the street number |
| 71 | Maracas | 1 m from the street number |

The ones marked "see below" have no usable street number, or the geocoder matched another street, so the old position
was confirmed by another source instead: Hoppers, 2 plats la plaça, the Public Library,
Mercat del Pla, Cattleya, Manolita and Biloba.

Google lists G-Bar Lleida as closed for good and Una Bola de Farggi as closed for now. Both are already hidden
(`is_active` is false).

## The database

The server only adds venues a database doesn't have, so the migration `MoveVenuesToVerifiedCoordinates` moves the
ones that are already there. It runs on startup like the others. A new database is seeded with the new positions.
Stored walking routes remember the positions they were asked for, so they are looked up again by themselves.

### Reverting

Locally, with the API stopped, from `backend/src/LinkUp.Api`:

```powershell
dotnet ef database update AddChangeTokens
```

The API applies pending migrations when it starts, so also go back to the code without this migration.

On the server, deploy the previous code and run the `UPDATE` from the migration's `Down` method on the database. Then
remove its row from the history, so that a later deploy can apply it again:

```sql
DELETE FROM "__EFMigrationsHistory" WHERE "MigrationId" = '20261222152901_MoveVenuesToVerifiedCoordinates';
```
