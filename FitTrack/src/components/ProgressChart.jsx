import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Line
} from 'recharts';
import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';
import { TrendDown, TrendUp, ChartLine, Minus } from '@phosphor-icons/react';
import { interpretWeightChange } from '../utils/weightProgress';

// Couleur selon la lecture de l'objectif, jamais selon le seul sens de la variation
const TONE_COLORS = {
  aligned: 'var(--success)',
  opposite: 'var(--warning)',
  stable: 'var(--accent)',
  neutral: 'var(--text-secondary)'
};

const formatKg = (n) => `${n.toFixed(1)} kg`;

// Infobulle : lit la série de poids par sa clé, la ligne d'objectif pouvant venir en premier
export function WeightTooltip({ active, payload }) {
  const point = active ? payload?.find((p) => p.dataKey === 'value') : null;
  if (!point) return null;
  return (
        <div style={{
          background: 'var(--surface-elevated)',
          padding: '11px 14px',
          borderRadius: 'var(--r-md)',
          boxShadow: 'var(--shadow-lg)',
          border: '1px solid var(--accent-line)'
        }}>
          <p style={{
            fontSize: '11px',
            fontWeight: '700',
            color: 'var(--text-tertiary)',
            textTransform: 'uppercase',
            letterSpacing: '0.6px',
            marginBottom: '5px'
          }}>
            {point.payload.fullDate}
          </p>
          <p style={{
            fontSize: '20px',
            fontWeight: '800',
            color: 'var(--accent)',
            letterSpacing: '-0.5px',
            fontVariantNumeric: 'tabular-nums',
            margin: 0
          }}>
            {point.value} kg
          </p>
          {point.payload.target && (
            <p style={{ 
              fontSize: '12px', 
              color: 'var(--text-tertiary)',
              marginTop: '4px',
              marginBottom: 0
            }}>
              Objectif: {point.payload.target} kg
            </p>
          )}
        </div>
  );
}

function ProgressChart({ data, targetWeight, goal }) {
  // Dérivé à chaque rendu : aucune statistique ne peut rester d'une période précédente
  const chartData = (data ?? []).map(item => ({
    date: format(parseISO(item.recorded_at), 'dd MMM', { locale: fr }),
    fullDate: format(parseISO(item.recorded_at), 'dd MMMM yyyy', { locale: fr }),
    value: Number(item.weight),
    target: targetWeight
  }));

  if (chartData.length === 0) {
    return (
      <div style={{
        padding: '40px',
        textAlign: 'center',
        color: 'var(--text-tertiary)'
      }}>
        <div style={{
          width: '68px',
          height: '68px',
          borderRadius: '50%',
          background: 'var(--accent-ghost)',
          border: '1px solid var(--accent-line)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 16px',
          color: 'var(--accent)'
        }}>
          <ChartLine size={32} />
        </div>
        <p style={{ fontWeight: '700', marginBottom: '4px', color: 'var(--text-primary)' }}>
          Aucune donnée disponible
        </p>
        <p style={{ fontSize: '13px' }}>
          Commencez à enregistrer votre poids pour voir l'évolution
        </p>
      </div>
    );
  }

  const current = chartData[chartData.length - 1].value;
  const hasChange = chartData.length >= 2;
  // Arrondi à l'affichage (0,1 kg) avant lecture : « 0.0 kg » ne peut pas être lu comme une hausse
  const change = Math.round((current - chartData[0].value) * 10) / 10;
  const reading = interpretWeightChange(change, goal);
  const toneColor = TONE_COLORS[reading.tone];
  const TrendIcon = reading.direction === 'up' ? TrendUp : reading.direction === 'down' ? TrendDown : Minus;
  const signedChange = `${change > 0 ? '+' : change < 0 ? '−' : ''}${formatKg(Math.abs(change))}`;

  return (
    <div>
      {/* Statistiques */}
      <div style={{
        display: 'flex',
        gap: '12px',
        marginBottom: '20px',
        padding: '16px',
        background: 'var(--surface-sunken)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--r-md)'
      }}>
        <div style={{ flex: 1 }}>
          <div style={{ 
            fontSize: '13px', 
            color: 'var(--text-secondary)',
            fontWeight: '600',
            marginBottom: '4px'
          }}>
            Poids actuel
          </div>
          <div style={{ 
            fontSize: '24px', 
            fontWeight: '800',
            color: 'var(--text-primary)'
          }}>
            {formatKg(current)}
          </div>
        </div>
        
        <div style={{ flex: 1 }}>
          <div style={{ 
            fontSize: '13px', 
            color: 'var(--text-secondary)',
            fontWeight: '600',
            marginBottom: '4px'
          }}>
            Évolution
          </div>
          <div style={{ 
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}>
            {hasChange ? (
              <>
                <TrendIcon size={20} color={toneColor} />
                <span style={{ 
                  fontSize: '20px', 
                  fontWeight: '800',
                  color: toneColor
                }}>
                  {signedChange}
                </span>
              </>
            ) : (
              <span style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-secondary)' }}>—</span>
            )}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
            {hasChange ? reading.label : 'Une seule pesée sur la période'}
          </div>
        </div>
      </div>

      {/* Graphique */}
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart data={chartData} margin={{ top: 12, right: 8, left: -12, bottom: 4 }}>
          <defs>
            <linearGradient id="colorWeight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.38} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>

          {/* Grille horizontale seule : moins de bruit sous la courbe */}
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="var(--border)"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            axisLine={false}
            tickLine={false}
            tick={{ fill: 'var(--text-tertiary)', fontSize: 11, fontWeight: 600 }}
            dy={6}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tick={{ fill: 'var(--text-tertiary)', fontSize: 11, fontWeight: 600 }}
            domain={['dataMin - 2', 'dataMax + 2']}
            width={44}
          />
          <Tooltip
            content={<WeightTooltip />}
            cursor={{ stroke: 'var(--accent-line)', strokeWidth: 1, strokeDasharray: '4 4' }}
          />

          {targetWeight && (
            <Line
              type="monotone"
              dataKey="target"
              stroke="var(--text-tertiary)"
              strokeWidth={1.5}
              strokeDasharray="5 5"
              strokeLinecap="round"
              dot={false}
              activeDot={false}
              name="Objectif"
              isAnimationActive={false}
            />
          )}

          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--accent)"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            fillOpacity={1}
            fill="url(#colorWeight)"
            name="Poids"
            dot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 2 }}
            activeDot={{ r: 7, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 3 }}
            animationDuration={600}
            animationEasing="ease-out"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export default ProgressChart;
