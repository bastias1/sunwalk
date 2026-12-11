"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { useBarberia } from "@/components/barberia-provider";
import { revalidarCacheBarberia } from "@/app/[slug]/dashboard/cache-actions";

interface ProfileFormProps {
  userId: string;
  barberiaId: string;
  isProfesional: boolean;
  initialData: {
    nombre: string;
    apellido: string;
    telefono: string;
    correo: string;
    especialidad?: string;
  };
}

export function ProfileForm({ userId, barberiaId, isProfesional, initialData }: ProfileFormProps) {
  const { slug } = useBarberia();
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState(initialData);
  const router = useRouter();
  const supabase = createClient();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const tareas = [
        supabase
          .from('usuario')
          .update({
            telefono: formData.telefono,
          })
          .eq('id_usuario', userId),
      ];

      if (isProfesional && formData.especialidad !== undefined) {
        tareas.push(
          supabase
            .from('profesional')
            .update({
              especialidad: formData.especialidad || null,
            })
            .eq('id_barberia', barberiaId)
            .eq('id_profesional', userId)
        );
      }

      const resultados = await Promise.all(tareas);
      const fallo = resultados.find((r) => r.error);
      if (fallo?.error) throw fallo.error;

      toast.success('Perfil actualizado correctamente');
      if (isProfesional) void revalidarCacheBarberia(slug, ["home"]);
      router.refresh();
    } catch (error) {
      console.error('Error updating profile:', error);
      toast.error('Error al actualizar el perfil. Intenta de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="nombre">Nombre</Label>
          <Input
            id="nombre"
            value={formData.nombre}
            disabled
            className="bg-zinc-100 dark:bg-zinc-900 cursor-not-allowed"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="apellido">Apellido</Label>
          <Input
            id="apellido"
            value={formData.apellido}
            disabled
            className="bg-zinc-100 dark:bg-zinc-900 cursor-not-allowed"
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="telefono">Teléfono</Label>
          <Input
            id="telefono"
            type="tel"
            value={formData.telefono}
            onChange={(e) => setFormData({ ...formData, telefono: e.target.value })}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="correo">Correo Electrónico</Label>
          <Input
            id="correo"
            type="email"
            value={formData.correo}
            disabled
            className="bg-muted cursor-not-allowed"
          />
          <p className="text-xs text-muted-foreground">Se cambia en <Link href="/cuenta/perfil" className="underline underline-offset-4">Mi cuenta</Link>.</p>
        </div>

        {isProfesional && (
          <div className="space-y-2 md:col-span-2">
            <Label htmlFor="especialidad">Especialidad</Label>
            <Input
              id="especialidad"
              value={formData.especialidad || ''}
              onChange={(e) => setFormData({ ...formData, especialidad: e.target.value })}
              placeholder="Ej: Cortes clásicos, Fade, Barba..."
            />
          </div>
        )}
      </div>

      <Button type="submit" disabled={loading}>
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Guardando...
          </>
        ) : (
          'Guardar Cambios'
        )}
      </Button>
    </form>
  );
}
