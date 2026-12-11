"use client";

import { useEffect } from "react";
import { useClearCart } from "@/lib/cart-store";

/** El pago ya se aprobó: vacía el carrito de esta barbería. */
export function VaciarCarrito() {
    const clearCart = useClearCart();
    useEffect(() => {
        clearCart();
    }, [clearCart]);
    return null;
}
