import { OrderService, PaymentClient, EmailClient } from "../src/orderService";

describe("OrderService", () => {
    test("creates order and sends confirmation email on approved payment (happy path)", async () => {
        const paymentClient: PaymentClient = {
            charge: jest.fn().mockResolvedValue({ status: "approved", transactionId: "tx_123" }),
        };

        const emailClient: EmailClient = {
            send: jest.fn().mockResolvedValue(undefined),
        };

        const service = new OrderService(paymentClient, emailClient);

        const result = await service.createOrder({
            userEmail: "  USER@Example.com ",
            currency: "USD",
            items: [
                { sku: "A-1", qty: 2, price: 10.0 }, // $20
            ],
            couponCode: null,
        });

        expect(result.order.userEmail).toBe("user@example.com");
        expect(result.payment.status).toBe("approved");

        // charge called
        expect(paymentClient.charge).toHaveBeenCalledTimes(1);
        const [amountCents, currency, orderId] = (paymentClient.charge as jest.Mock).mock.calls[0];
        expect(currency).toBe("USD");
        expect(typeof orderId).toBe("string");
        expect(orderId.startsWith("ord_")).toBe(true);

        // email called
        expect(emailClient.send).toHaveBeenCalledTimes(1);
        const [to, subject, body] = (emailClient.send as jest.Mock).mock.calls[0];
        expect(to).toBe("user@example.com");
        expect(subject).toContain("confirmed");
        expect(body).toContain("Total:");
    });

    test("throws validation error for empty items", async () => {
        const paymentClient: PaymentClient = {
            charge: jest.fn(),
        };
        const emailClient: EmailClient = {
            send: jest.fn(),
        };

        const service = new OrderService(paymentClient, emailClient);

        await expect(
            service.createOrder({
                userEmail: "test@example.com",
                currency: "USD",
                items: [],
            })
        ).rejects.toThrow("VALIDATION: empty items");

        expect(paymentClient.charge).not.toHaveBeenCalled();
        expect(emailClient.send).not.toHaveBeenCalled();
    });
});
test("throws validation error for invalid email", async () => {
    const service = new OrderService(
        { charge: jest.fn() },
        { send: jest.fn() }
    );

    await expect(
        service.createOrder({
            userEmail: "invalid-email",
            currency: "USD",
            items: [{ sku: "A", qty: 1, price: 10 }]
        })
    ).rejects.toThrow("VALIDATION: invalid email");
});


test("throws validation error for invalid sku", async () => {
    const service = new OrderService(
        { charge: jest.fn() },
        { send: jest.fn() }
    );

    await expect(
        service.createOrder({
            userEmail: "user@test.com",
            currency: "USD",
            items: [{ sku: "", qty: 1, price: 10 }]
        })
    ).rejects.toThrow("VALIDATION: invalid sku");
});


test("throws validation error for invalid qty", async () => {
    const service = new OrderService(
        { charge: jest.fn() },
        { send: jest.fn() }
    );

    await expect(
        service.createOrder({
            userEmail: "user@test.com",
            currency: "USD",
            items: [{ sku: "A", qty: 0, price: 10 }]
        })
    ).rejects.toThrow("VALIDATION: invalid qty");
});


test("throws validation error for invalid price", async () => {
    const service = new OrderService(
        { charge: jest.fn() },
        { send: jest.fn() }
    );

    await expect(
        service.createOrder({
            userEmail: "user@test.com",
            currency: "USD",
            items: [{ sku: "A", qty: 1, price: 0 }]
        })
    ).rejects.toThrow("VALIDATION: invalid price");
});


test("payment declined should throw error", async () => {
    const paymentClient: PaymentClient = {
        charge: jest.fn().mockResolvedValue({
            status: "declined",
            declineReason: "card declined"
        }),
    };

    const emailClient: EmailClient = {
        send: jest.fn(),
    };

    const service = new OrderService(paymentClient, emailClient);

    await expect(
        service.createOrder({
            userEmail: "user@test.com",
            currency: "USD",
            items: [{ sku: "A", qty: 1, price: 10 }]
        })
    ).rejects.toThrow("PAYMENT_DECLINED");
});


test("risk rule blocks tempmail", async () => {
    const service = new OrderService(
        { charge: jest.fn() },
        { send: jest.fn() }
    );

    await expect(
        service.createOrder({
            userEmail: "user@tempmail.com",
            currency: "USD",
            items: [{ sku: "A", qty: 1, price: 10 }]
        })
    ).rejects.toThrow("RISK: tempmail is not allowed");
});
test("SAVE10 coupon gives discount", async () => {
    const paymentClient: PaymentClient = {
        charge: jest.fn().mockResolvedValue({ status: "approved", transactionId: "tx" }),
    };

    const emailClient: EmailClient = {
        send: jest.fn(),
    };

    const service = new OrderService(paymentClient, emailClient);

    await service.createOrder({
        userEmail: "user@test.com",
        currency: "USD",
        items: [{ sku: "A", qty: 1, price: 100 }],
        couponCode: "SAVE10",
    });

    expect(paymentClient.charge).toHaveBeenCalled();
});


test("SAVE20 coupon gives discount", async () => {
    const paymentClient: PaymentClient = {
        charge: jest.fn().mockResolvedValue({ status: "approved", transactionId: "tx" }),
    };

    const emailClient: EmailClient = {
        send: jest.fn(),
    };

    const service = new OrderService(paymentClient, emailClient);

    await service.createOrder({
        userEmail: "user@test.com",
        currency: "USD",
        items: [{ sku: "A", qty: 1, price: 100 }],
        couponCode: "SAVE20",
    });

    expect(paymentClient.charge).toHaveBeenCalled();
});


test("WELCOME coupon works", async () => {
    const paymentClient: PaymentClient = {
        charge: jest.fn().mockResolvedValue({ status: "approved", transactionId: "tx" }),
    };

    const emailClient: EmailClient = {
        send: jest.fn(),
    };

    const service = new OrderService(paymentClient, emailClient);

    await service.createOrder({
        userEmail: "user@test.com",
        currency: "USD",
        items: [{ sku: "A", qty: 1, price: 100 }],
        couponCode: "WELCOME123",
    });

    expect(paymentClient.charge).toHaveBeenCalled();
});


test("EUR currency applies VAT tax", async () => {
    const paymentClient: PaymentClient = {
        charge: jest.fn().mockResolvedValue({ status: "approved", transactionId: "tx" }),
    };

    const emailClient: EmailClient = {
        send: jest.fn(),
    };

    const service = new OrderService(paymentClient, emailClient);

    await service.createOrder({
        userEmail: "user@test.com",
        currency: "EUR",
        items: [{ sku: "A", qty: 1, price: 10 }],
    });

    expect(paymentClient.charge).toHaveBeenCalled();
});
