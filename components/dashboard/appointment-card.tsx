'use client';

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Appointment } from "@/lib/services/dashboard-service";
import { Check, Clock, User, X } from "lucide-react";
import { updateBookingStatus } from "@/app/[slug]/dashboard/actions";
import { silenciarAvisosDeReservas } from "@/components/dashboard/reservas-realtime";
import { formatCLP, formatFecha } from "@/lib/datetime";
import { useState } from "react";
import { toast } from "sonner";

// La asistencia se corrige (asistió <-> ausente) hasta 3 días después; lo mismo aplica el trigger en la BD
const PLAZO_CORRECCION_MS = 3 * 24 * 60 * 60 * 1000;

const AVISO: Record<string, string> = {
    completada: "Cita marcada como asistió",
    no_asistio: "Cita marcada como ausente",
    cancelada: "Cita cancelada: le avisamos al cliente por correo",
};

interface AppointmentCardProps {
    appointment: Appointment;
}

export function AppointmentCard({ appointment }: AppointmentCardProps) {
    const [isLoading, setIsLoading] = useState(false);
    const [motivo, setMotivo] = useState("");

    const handleStatusUpdate = async (status: string, motivoCancelacion?: string) => {
        try {
            setIsLoading(true);
            // El aviso en tiempo real de "se canceló" sería de este mismo cambio
            if (status === "cancelada") silenciarAvisosDeReservas(5_000);
            const r = await updateBookingStatus(appointment.id, status, motivoCancelacion);
            if (r.error) toast.error(r.error);
            else toast.success(AVISO[status]);
        } catch {
            toast.error('Error al actualizar el estado de la cita');
        } finally {
            setIsLoading(false);
        }
    };

    const inicio = new Date(appointment.inicio).getTime();
    const ahora = Date.now();
    const abierta = appointment.estado === "pendiente" || appointment.estado === "confirmada";
    const marcada = appointment.estado === "completada" || appointment.estado === "no_asistio";
    const empezo = ahora >= inicio;
    const corregible = marcada && ahora <= inicio + PLAZO_CORRECCION_MS;
    const otroEstado = appointment.estado === "completada" ? "no_asistio" : "completada";
    const nombreCliente = [appointment.cliente?.nombre, appointment.cliente?.apellido].filter(Boolean).join(" ") || "este cliente";
    const cuando = `${formatFecha(appointment.fecha, "EEE d 'de' MMMM")} a las ${appointment.hora}`;

    return (
        <div
            className="flex items-start gap-3 p-3 rounded-lg border hover:bg-accent transition-colors"
        >
            <div className="flex-shrink-0 mt-1">
                <div className="h-10 w-10 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center">
                    <User className="h-5 w-5 text-blue-600 dark:text-blue-400" />
                </div>
            </div>
            <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold">
                    {appointment.cliente?.nombre} {appointment.cliente?.apellido}
                </p>
                <p className="text-xs text-muted-foreground">
                    {appointment.servicio?.nombre || "Sin servicio"}
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-1">
                    <Badge variant="default" className="text-xs">
                        <Clock className="h-3 w-3 mr-1" />
                        {appointment.hora}
                    </Badge>
                    <Badge className={
                        appointment.estado === "confirmada" || appointment.estado === "completada"
                            ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 hover:bg-green-200 dark:hover:bg-green-900/50 text-xs"
                            : appointment.estado === "cancelada" || appointment.estado === "no_asistio"
                                ? "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-900/50 text-xs"
                                : "bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-200 dark:hover:bg-yellow-900/50 text-xs"
                    }>
                        {appointment.estado === "confirmada" ? "✓ Confirmada"
                            : appointment.estado === "completada" ? "✓ Completada"
                                : appointment.estado === "cancelada" ? "✗ Cancelada"
                                    : appointment.estado === "no_asistio" ? "✗ Ausente"
                                        : "⏳ Pendiente"}
                    </Badge>
                </div>
                {appointment.estado === "cancelada" && appointment.motivo_cancelacion && (
                    <p className="text-xs text-muted-foreground mt-1 break-words">Motivo: {appointment.motivo_cancelacion}</p>
                )}
            </div>
            <div className="flex flex-col items-end gap-2">
                <p className="text-sm font-semibold text-green-600 dark:text-green-400">
                    {formatCLP(appointment.servicio?.precio)}
                </p>
                {abierta && !empezo && (
                    <AlertDialog onOpenChange={(abierto) => { if (!abierto) setMotivo(""); }}>
                        <AlertDialogTrigger asChild>
                            <Button size="sm" variant="outline" className="h-8" disabled={isLoading}>
                                Cancelar
                            </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>¿Cancelar la cita de {nombreCliente}?</AlertDialogTitle>
                                <AlertDialogDescription>
                                    {appointment.servicio?.nombre ?? "Cita"} del {cuando}. El horario queda libre y le enviaremos
                                    un correo al cliente para que agende otra cita.
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <div className="space-y-2">
                                <Label htmlFor={`motivo-${appointment.id}`}>Motivo (opcional, se le enviará al cliente)</Label>
                                <Textarea
                                    id={`motivo-${appointment.id}`}
                                    value={motivo}
                                    onChange={(e) => setMotivo(e.target.value)}
                                    maxLength={300}
                                    rows={3}
                                />
                            </div>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Volver</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleStatusUpdate("cancelada", motivo)}>
                                    Cancelar cita
                                </AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
                {corregible && (
                    <AlertDialog>
                        <AlertDialogTrigger asChild>
                            <Button size="sm" variant="link" className="h-auto p-0 text-xs" disabled={isLoading}>
                                Corregir
                            </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            <AlertDialogHeader>
                                <AlertDialogTitle>
                                    ¿Cambiar la cita de {nombreCliente} a {otroEstado === "completada" ? "Asistió" : "Ausente"}?
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                    {otroEstado === "completada"
                                        ? `Cita del ${cuando}. Si el cliente había dejado una reseña, vuelve a publicarse.`
                                        : `Cita del ${cuando}. Si el cliente dejó una reseña, se archiva y deja de mostrarse.`}
                                </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                                <AlertDialogCancel>Volver</AlertDialogCancel>
                                <AlertDialogAction onClick={() => handleStatusUpdate(otroEstado)}>Cambiar</AlertDialogAction>
                            </AlertDialogFooter>
                        </AlertDialogContent>
                    </AlertDialog>
                )}
                {abierta && empezo && (
                    <div className="flex gap-1">
                        <Button
                            size="icon"
                            variant="outline"
                            className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50 dark:hover:bg-green-900/20"
                            onClick={() => handleStatusUpdate('completada')}
                            disabled={isLoading}
                            title="Marcar como asistió"
                        >
                            <Check className="h-4 w-4" />
                        </Button>
                        <Button
                            size="icon"
                            variant="outline"
                            className="h-8 w-8 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20"
                            onClick={() => handleStatusUpdate('no_asistio')}
                            disabled={isLoading}
                            title="Marcar como ausente"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                )}
            </div>
        </div>
    );
}
