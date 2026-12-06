// Ranking de puntos: Encuestas (1 punto por encuesta votada) + Dinámicas (los puntos de cada dinámica en la que participó).
// Mensual (mes del calendario) o anual (total del año). Las administradoras no entran en el ranking.
const db = require('../../core/db'), { requireAuth } = require('../auth/service'), { ah } = require('../../core/http');
// Zona horaria con la que se decide a qué mes pertenece una encuesta.
const TZ = process.env.RANKING_TZ || 'America/Guayaquil';
exports.register = ({ app }) => {
  app.get('/api/ranking', requireAuth, ah(async (req, res) => {
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month : null;
    const year = /^\d{4}$/.test(req.query.year || '') ? req.query.year : null;
    if (!month && !year) return res.status(400).json({ error: 'Elige un mes o un año' });
    const period = month || year; // las fechas de las dinámicas son texto AAAA-MM-DD: el prefijo sirve para mes y año
    const rows = await db.all(`WITH pp AS (
        SELECT pv.member_id,count(DISTINCT pv.poll_id)::int pts FROM poll_votes pv JOIN polls p ON p.id=pv.poll_id
        WHERE pv.counted AND pv.member_id IS NOT NULL AND p.status='closed' AND starts_with(to_char(p.sent_at AT TIME ZONE $2,'YYYY-MM'),$1)
        GROUP BY pv.member_id),
      dp AS (
        SELECT pa.member_id,sum(e.points)::int pts,count(*)::int n FROM participations pa JOIN events e ON e.id=pa.event_id
        WHERE e.kind='dynamic' AND pa.participated=1 AND starts_with(e.event_date,$1) GROUP BY pa.member_id)
      SELECT m.id,m.nickname,m.country,m.active,COALESCE(pp.pts,0) polls,COALESCE(dp.pts,0) dynamics,COALESCE(dp.n,0) dynamics_count,
        COALESCE(pp.pts,0)+COALESCE(dp.pts,0) total
      FROM members m LEFT JOIN pp ON pp.member_id=m.id LEFT JOIN dp ON dp.member_id=m.id
      WHERE pp.pts>0 OR dp.pts>0 ORDER BY total DESC,lower(m.nickname)`, [period, TZ]);
    const totals = await db.one(`SELECT
        (SELECT count(*) FROM polls p WHERE p.status='closed' AND starts_with(to_char(p.sent_at AT TIME ZONE $2,'YYYY-MM'),$1))::int polls,
        (SELECT count(*) FROM events e WHERE e.kind='dynamic' AND starts_with(e.event_date,$1))::int dynamics`, [period, TZ]);
    res.json({ period, rows, totals });
  }));
};
