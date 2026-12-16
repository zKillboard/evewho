const {playerFilter} = require('../classes/entity');

module.exports = {
    exec: f,
    span: 28800
}

function leaders(mysql, type) {
    // Match the database calendar used by the daily membership snapshots.
    return mysql.query(`
        select top5.*, top5.memberCount - prior.member_count as weeklyChange
        from (
            select ${type}_id id, name, memberCount from ew_${type}s
            where ${type === 'corporation' ? playerFilter + ' and ' : ''}memberCount > 0
            order by memberCount desc, name, id limit 5
        ) top5
        left join ew_member_counts prior on prior.entity_type = ?
            and prior.entity_id = top5.id
            and prior.snapshot_date = current_date - interval 7 day
        order by top5.memberCount desc, top5.name, top5.id`, [type]);
}

async function f(app) {
    const stats = await app.mysql.queryRow(`
        select
            (select count(*) from ew_alliances) alliance_count,
            (select count(*) from ew_corporations) corporation_count,
            (select count(*) from ew_characters) character_count,
            (select count(*) from ew_corporations where is_npc_corp = 0) player_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 1) npc_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and alliance_id != 0) allied_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and alliance_id = 0) independent_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and active != 0) active_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and active = 0) inactive_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and memberCount > 0) non_empty_corporation_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and memberCount = 0) empty_corporation_count,
            (select count(*) from ew_alliances where corp_count > 0) populated_alliance_count,
            (select count(*) from ew_alliances where corp_count = 0) empty_alliance_count,
            (select count(*) from ew_alliances where faction_id != 0) faction_alliance_count,
            (select count(*) from ew_characters where alliance_id != 0) characters_in_alliances_count,
            (select count(*) from ew_characters where alliance_id = 0) unaffiliated_character_count,
            (select count(*) from ew_characters where faction_id != 0) faction_character_count,
            (select count(*) from ew_corporations where is_npc_corp = 0 and faction_id != 0) faction_corporation_count,
            (select count(*) from ew_characters ch left join ew_corporations corp on corp.corporation_id = ch.corporation_id where corp.is_npc_corp = 1) characters_in_npc_corporations_count,
            (select count(*) from ew_characters ch left join ew_corporations corp on corp.corporation_id = ch.corporation_id where corp.is_npc_corp = 0) characters_in_non_npc_corporations_count,
            (select count(*) from ew_characters ch left join ew_corporations corp on corp.corporation_id = ch.corporation_id where corp.is_npc_corp = 0 and corp.faction_id != 0) characters_in_faction_corporations_count,
            (select count(*) from ew_characters ch left join ew_alliances al on al.alliance_id = ch.alliance_id where al.faction_id != 0) characters_in_faction_alliances_count,
            (select avg(y.alliance_activity) from (select avg(c.active) alliance_activity from ew_corporations c where c.is_npc_corp = 0 and c.alliance_id != 0 group by c.alliance_id) y) alliance_activity_score,
            (select count(*) from ew_characters where history_added = 1) history_complete_count,
            (select count(*) from ew_characters where history_added = 0) history_pending_count,
            (select count(*) from ew_characters where recent_change = 1) recent_change_count,
            (select avg(memberCount) from ew_corporations where is_npc_corp = 0) avg_player_corporation_members,
            (select avg(memberCount) from ew_alliances where corp_count > 0) avg_alliance_members
    `);

    const corporations = await leaders(app.mysql, 'corporation');
    const alliances = await leaders(app.mysql, 'alliance');
    const generated = new Date().toISOString();
    const summary = {
        ...stats, corporations, alliances,
        generated_at: generated,
        refresh_interval_hours: module.exports.span / 3600
    };
    const date = generated.slice(0, 10);
    await app.mysql.query(`
        insert into ew_site_stats (snapshot_date, summary) values (?, ?)
        on duplicate key update summary = values(summary)`, [date, JSON.stringify(summary)]);
    await app.mysql.query('delete from ew_site_stats where snapshot_date < date_sub(?, interval 89 day)', [date]);
    console.log('[' + generated + '] Stats generated');
}
