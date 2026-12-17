const {playerFilter} = require('../classes/entity');

module.exports = {
    exec: f,
    span: 86400
}

async function f(app) {
    const rows = await app.mysql.query(`
        with movers as (
            select distinct h.character_id, ch.corporation_id current_corp
            from ew_history h join ew_history next_job
                on next_job.character_id = h.character_id and next_job.start_date = h.end_date
            join ew_characters ch on ch.character_id = h.character_id
            where h.end_date between now() - interval 1 year and now()
                and h.corporation_id > 0 and next_job.corporation_id > 0
                and h.corporation_id != next_job.corporation_id and next_job.corporation_id != 1000001
        ), jobs as (
            select h.character_id, h.corporation_id, h.record_id, h.start_date, h.end_date, movers.current_corp,
                lag(h.end_date) over (partition by h.character_id, h.corporation_id
                    order by h.start_date, h.record_id) previous_end
            from ew_history h join movers using (character_id) join ew_corporations c using (corporation_id)
            where ${playerFilter} and h.character_id > 0 and h.start_date <= now()
        ), stays as (
            select character_id, current_corp, corporation_id, start_date, coalesce(end_date, now()) ended,
                sum(previous_end is null or previous_end < start_date) over (
                    partition by character_id, corporation_id order by start_date, record_id) stay
            from jobs where end_date is null or end_date > start_date
        ), lengths as (
            select character_id, current_corp, timestampdiff(second, min(start_date), max(ended)) duration
            from stays group by character_id, current_corp, corporation_id, stay
        ), ordered_stays as (
            select character_id, current_corp, duration,
                row_number() over (partition by character_id order by duration) rn,
                count(*) over (partition by character_id) total
            from lengths
        ), periods as (
            select j.character_id, j.current_corp, j.corporation_id, a.alliance_id,
                greatest(j.start_date, a.start_date) joined,
                least(coalesce(j.end_date, now()), coalesce(a.end_date, now()), now()) departed
            from jobs j join ew_corporation_alliance_history a on a.corporation_id = j.corporation_id
                and a.alliance_id > 0 and a.start_date < coalesce(j.end_date, now())
                and (a.end_date is null or a.end_date > j.start_date)
        ), transfers as (
            select character_id, current_corp, corporation_id, alliance_id, joined,
                lag(corporation_id) over career prior_corp,
                lag(alliance_id) over career prior_alliance, lag(departed) over career prior_end
            from periods where departed > joined
            window career as (partition by character_id order by joined, departed, alliance_id)
        ), leaders as (
            (select 'allianceChanges' category, character_id, count(*) score, current_corp corp_id
             from transfers where alliance_id != prior_alliance or joined > prior_end
             group by character_id, current_corp order by score desc, character_id limit 10)
            union all
            (select 'corpReturns', character_id, count(*) score, current_corp
             from jobs where corporation_id = current_corp and previous_end < start_date
             group by character_id, current_corp order by score desc, character_id limit 10)
            union all
            (select 'ceos', ceoID, memberCount, corporation_id from ew_corporations
             join movers on movers.character_id = ceoID and movers.current_corp = corporation_id
             where ${playerFilter} and ceoID > 0 and memberCount > 0
             order by memberCount desc, corporation_id limit 10)
            union all
            (select 'founders', creator_id, count(*) score, current_corp from ew_corporations
             join movers on movers.character_id = creator_id
             where ${playerFilter} and date_founded between current_date - interval 1 year and current_date
             group by creator_id, current_corp order by score desc, creator_id limit 10)
            union all
            (select 'joins', character_id, count(distinct corporation_id) score, current_corp
             from jobs group by character_id, current_corp order by score desc, character_id limit 10)
            union all
            (select 'returns', character_id, count(distinct corporation_id) score, current_corp
             from jobs where previous_end < start_date
             group by character_id, current_corp order by score desc, character_id limit 10)
            union all
            (select 'hoppers', character_id, avg(duration) score, current_corp
             from ordered_stays where total >= 20 and rn between floor((total + 1) / 2) and floor((total + 2) / 2)
             group by character_id, current_corp order by score, character_id limit 10)
            union all
            (select 'internalMoves', character_id, count(*) score, current_corp
             from transfers where corporation_id != prior_corp and alliance_id = prior_alliance and joined = prior_end
             group by character_id, current_corp order by score desc, character_id limit 10)
        )
        select l.category, l.character_id id, ch.name, l.score, l.corp_id, corp.name corp_name
        from leaders l left join ew_characters ch on ch.character_id = l.character_id
        left join ew_corporations corp on corp.corporation_id = l.corp_id
        order by l.category, case when l.category = 'hoppers' then l.score end,
            l.score desc, l.character_id, l.corp_id`);
    const rankings = {};
    for (const {category, ...pilot} of rows) {
        (rankings[category] ||= []).push(pilot);
    }
    await app.redis.set('char:career_rankings', JSON.stringify(rankings));
}
