"use client";

import { useState, useEffect } from "react";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Trash2, Loader2, Star } from "lucide-react";
import { toast } from "sonner";
import { useBarberia } from "@/components/barberia-provider";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PublicReview } from "@/components/reviews/review-card";

interface ReviewsTableProps {
    canDelete: boolean;
    initialReviews?: PublicReview[];
}

export function ReviewsTable({ canDelete, initialReviews }: ReviewsTableProps) {
    const { slug } = useBarberia();
    const [reviews, setReviews] = useState<PublicReview[]>(initialReviews ?? []);
    const [loading, setLoading] = useState(initialReviews === undefined);
    const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
    const [deletingId, setDeletingId] = useState<number | null>(null);

    const fetchReviews = async () => {
        try {
            const response = await fetch(`/api/reviews?barberia=${slug}&limit=200`);
            const data = await response.json();
            if (data.reviews) {
                setReviews(data.reviews);
            }
        } catch (error) {
            console.error("Error fetching reviews:", error);
            toast.error("Error al cargar reseñas");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (initialReviews === undefined) fetchReviews();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleDelete = async (id: number) => {
        setDeletingId(id);
        try {
            const response = await fetch(`/api/reviews/${id}?barberia=${slug}`, {
                method: "DELETE",
            });

            if (!response.ok) {
                throw new Error("Failed to delete review");
            }

            toast.success("Reseña eliminada correctamente");
            setReviews((prev) => prev.filter((r) => r.id !== id));
            setConfirmDeleteId(null);
        } catch (error) {
            console.error("Error deleting review:", error);
            toast.error("Error al eliminar la reseña");
        } finally {
            setDeletingId(null);
        }
    };

    if (loading) {
        return (
            <div className="flex justify-center p-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    return (
        <div className="rounded-md border">
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>Cliente</TableHead>
                        <TableHead>Calificación</TableHead>
                        <TableHead>Comentario</TableHead>
                        <TableHead>Barbero / Producto</TableHead>
                        {canDelete && <TableHead className="text-right">Acciones</TableHead>}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {reviews.length === 0 ? (
                        <TableRow>
                            <TableCell colSpan={canDelete ? 5 : 4} className="text-center h-24 text-muted-foreground">
                                No hay reseñas registradas.
                            </TableCell>
                        </TableRow>
                    ) : (
                        reviews.map((review) => (
                            <TableRow key={review.id}>
                                <TableCell className="font-medium">
                                    {review.autor}
                                </TableCell>
                                <TableCell>
                                    <div className="flex items-center gap-1">
                                        <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                                        <span>{review.calificacion}</span>
                                    </div>
                                </TableCell>
                                <TableCell className="max-w-[300px] truncate" title={review.comentario ?? undefined}>
                                    {review.comentario || <span className="text-muted-foreground italic">Sin comentario</span>}
                                </TableCell>
                                <TableCell>
                                    {review.producto || review.profesional || (
                                        <span className="text-muted-foreground italic">General</span>
                                    )}
                                </TableCell>
                                {canDelete && (
                                <TableCell className="text-right">
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        aria-label={`Eliminar reseña de ${review.autor}`}
                                        className="text-destructive hover:text-destructive hover:bg-destructive/10"
                                        onClick={() => setConfirmDeleteId(review.id)}
                                    >
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </TableCell>
                                )}
                            </TableRow>
                        ))
                    )}
                </TableBody>
            </Table>

            {canDelete && (
                <AlertDialog open={confirmDeleteId !== null} onOpenChange={(open) => { if (!open) setConfirmDeleteId(null); }}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>¿Estás seguro?</AlertDialogTitle>
                            <AlertDialogDescription>
                                Esta acción no se puede deshacer. La reseña será eliminada permanentemente.
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction
                                onClick={() => confirmDeleteId !== null && handleDelete(confirmDeleteId)}
                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                                {deletingId !== null ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                    "Eliminar"
                                )}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            )}
        </div>
    );
}
