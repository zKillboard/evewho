# EveWho

[EveWho](https://evewho.com) lets you look up pilots, corporations and
alliances in EVE Online and follow how their paths have crossed.

Recognize a name in local? Look up the pilot to see who they fly with today.
Their employment history shows which corporations and alliances they've
flown with, when they joined and how long they stayed. You might find you
were corpmates years ago.

If you're looking for a new corporation, browse its roster and see who's
joined or left recently. Two corps can have the same number of pilots today
and a very different history. Check how many members have stuck around for
the last 90 days and who the longest-serving pilots are.

On an alliance page, you can see which corporations make up the alliance,
which are the largest and which have been there the longest. Follow a
corporation back through its alliance history to see where it came from.

For a look at recent combat, each profile shows recorded kills and losses,
the ships flown most often and the regions where the fighting took place.

EveWho is part of the [zz Suite](https://zzeve.com).

## FAQ

**Where does the data come from?**

Membership data comes from [EVE Online's ESI](https://developers.eveonline.com/api-explorer).
Combat history comes from [zKillboard](https://zkillboard.com). Both update in the background.

**What does Delta mean?**

The change in membership over seven days. A corporation that grew from
13 pilots to 18 has a delta of +5.

**How is corporation activity measured?**

By the number of recruits in the last 90 days.

**How are Pirate and Carebear corporations ranked?**

By average pilot security status multiplied by the logarithm of the member count.

## API

    https://evewho.com/api/character/1633218082
    https://evewho.com/api/corplist/98330748
    https://evewho.com/api/allilist/99006319
    https://evewho.com/api/corpjoined/98330748
    https://evewho.com/api/corpdeparted/98330748

Lists show up to 500 entries per page. Append `/page/2` for the next page.
Please send a `User-Agent` header and limit requests to 10 per 30 seconds.
