"use client";

import { memo } from "react";
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";

function AttendanceTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { dataKey: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover text-popover-foreground shadow-sm p-2 text-xs">
      <p className="font-medium mb-1">{label}</p>
      {payload.map((entry) => (
        <div key={entry.dataKey} className="flex items-center gap-1.5">
          <span style={{ color: entry.color }}>●</span>
          <span>Asistencia: {entry.value}%</span>
        </div>
      ))}
    </div>
  );
}

export const ClientsSparkline = memo(function ClientsSparkline({
  data,
}: {
  data: { key: string; label: string; count: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={48}>
      <AreaChart data={data} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="gradNuevos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area
          type="monotone"
          dataKey="count"
          stroke="#3b82f6"
          strokeWidth={1.5}
          fill="url(#gradNuevos)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
});

export const AttendanceAreaChart = memo(function AttendanceAreaChart({
  data,
}: {
  data: { month: string; asistencia: number; ausencia: number }[];
}) {
  return (
    <ResponsiveContainer width="100%" height={140}>
      <AreaChart data={data} margin={{ top: 0, right: 8, left: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="gradAsistencia" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#22c55e" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="month"
          tick={{ fontSize: 11 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip content={<AttendanceTooltip />} />
        <Area
          type="monotone"
          dataKey="asistencia"
          stroke="#22c55e"
          strokeWidth={2}
          fill="url(#gradAsistencia)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
});
