export type OrderItem = {
    sku: string;
    qty: number;
    price: number; // per unit
};

export type Order = {
    id: string;
    userEmail: string;
    items: OrderItem[];
    couponCode?: string | null;
    createdAtIso: string;
};

export type PaymentResult = {
    status: "approved" | "declined";
    transactionId?: string;
    declineReason?: string;
};

export interface PaymentClient {
    charge(amountCents: number, currency: "USD" | "EUR", orderId: string): Promise<PaymentResult>;
}

export interface EmailClient {
    send(to: string, subject: string, body: string): Promise<void>;
}

export type CreateOrderInput = {
    userEmail: string;
    items: OrderItem[];
    couponCode?: string | null;
    currency: "USD" | "EUR";
};

export type CreateOrderResult = {
    order: Order;
    totalCents: number;
    payment: PaymentResult;
};

/**
 * OrderService — навмисно має багато логіки, яку студенти повинні покрити тестами.
 * Частина вже покрита “базовими” тестами (~30%).
 */
export class OrderService {
    constructor(
        private readonly paymentClient: PaymentClient,
        private readonly emailClient: EmailClient
    ) {}

    async createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
        this.validateInput(input);

        const normalizedEmail = input.userEmail.trim().toLowerCase();
        const orderId = this.generateId();
        const createdAtIso = new Date().toISOString();

        const subtotalCents = this.calcSubtotalCents(input.items);
        const discountCents = this.calcDiscountCents(subtotalCents, input.couponCode);
        const shippingCents = this.calcShippingCents(subtotalCents, input.currency);
        const taxCents = this.calcTaxCents(subtotalCents - discountCents, input.currency);

        const totalCents = Math.max(0, subtotalCents - discountCents) + shippingCents + taxCents;

        this.applyRiskRules(normalizedEmail, totalCents);

        const payment = await this.paymentClient.charge(totalCents, input.currency, orderId);

        if (payment.status === "declined") {
            throw new Error(`PAYMENT_DECLINED: ${payment.declineReason ?? "unknown"}`);
        }

        const order: Order = {
            id: orderId,
            userEmail: normalizedEmail,
            items: input.items.map((i) => ({ ...i })),
            couponCode: input.couponCode ?? null,
            createdAtIso,
        };

        await this.emailClient.send(
            normalizedEmail,
            `Order ${order.id} confirmed`,
            this.buildEmailBody(order, totalCents, input.currency)
        );

        return { order, totalCents, payment };
    }

    private validateInput(input: CreateOrderInput) {
        if (!input.userEmail || !input.userEmail.includes("@")) {
            throw new Error("VALIDATION: invalid email");
        }
        if (!Array.isArray(input.items) || input.items.length === 0) {
            throw new Error("VALIDATION: empty items");
        }
        for (const it of input.items) {
            if (!it.sku || typeof it.sku !== "string") throw new Error("VALIDATION: invalid sku");
            if (!Number.isInteger(it.qty) || it.qty <= 0) throw new Error("VALIDATION: invalid qty");
            if (typeof it.price !== "number" || it.price <= 0) throw new Error("VALIDATION: invalid price");
            if (!Number.isFinite(it.price)) throw new Error("VALIDATION: invalid price");
        }
    }

    private calcSubtotalCents(items: OrderItem[]): number {
        let sum = 0;
        for (const it of items) {
            sum += Math.round(it.price * 100) * it.qty;
        }
        return sum;
    }

    private calcDiscountCents(subtotalCents: number, couponCode?: string | null): number {
        const code = (couponCode ?? "").trim().toUpperCase();
        if (!code) return 0;

        if (code === "SAVE10") return Math.floor(subtotalCents * 0.1);
        if (code === "SAVE20") return Math.floor(subtotalCents * 0.2);
        if (code === "FREESHIP") return 0;
        if (code.startsWith("WELCOME")) return Math.min(1500, Math.floor(subtotalCents * 0.05));
        throw new Error("VALIDATION: unknown coupon");
    }

    private calcShippingCents(subtotalCents: number, currency: "USD" | "EUR"): number {
        const base = currency === "USD" ? 799 : 699;
        if (subtotalCents >= 5000) return 0;
        return base;
    }

    private calcTaxCents(taxableCents: number, currency: "USD" | "EUR"): number {
        if (taxableCents <= 0) return 0;

        if (currency === "EUR") {
            return Math.round(taxableCents * 0.2);
        }

        return Math.round(taxableCents * 0.0825);
    }

    private applyRiskRules(email: string, totalCents: number) {
        if (email.endsWith("@tempmail.com")) {
            throw new Error("RISK: tempmail is not allowed");
        }
        if (totalCents > 200_000) {
            throw new Error("RISK: amount too high");
        }
        if (email.includes("+") && totalCents > 50_000) {
            throw new Error("RISK: plus-alias high amount");
        }
    }

    private buildEmailBody(order: Order, totalCents: number, currency: "USD" | "EUR") {
        const money = this.formatMoney(totalCents, currency);
        const lines = order.items.map((i) => `- ${i.sku} x${i.qty}`);
        return [
            `Thanks for your purchase!`,
            ``,
            `Order: ${order.id}`,
            `Items:`,
            ...lines,
            ``,
            `Total: ${money}`,
        ].join("\n");
    }

    private formatMoney(cents: number, currency: "USD" | "EUR") {
        const amount = (cents / 100).toFixed(2);
        return currency === "USD" ? `$${amount}` : `€${amount}`;
    }

    private generateId() {
        return `ord_${Math.random().toString(16).slice(2, 10)}`;
    }
}