<?php

declare(strict_types=1);

/**
 * GET  /ventas/resumen   (vendedor, admin)
 * POST /ventas/nueva     (vendedor, admin)
 */

function ventas_resumen(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $enEspera = (int) $c->pdo
        ->query("SELECT COUNT(*) FROM solicitudes WHERE estado = 'En espera'")
        ->fetchColumn();

    $disponibles = (int) $c->pdo
        ->query("SELECT COUNT(*) FROM vehiculos WHERE estado = 'Disponible'")
        ->fetchColumn();

    $hoy = $c->pdo->query(
        'SELECT COUNT(*) AS vendidos, COALESCE(SUM(total), 0) AS total
           FROM ventas
          WHERE DATE(fecha_venta) = CURDATE()'
    )->fetch();

    json([
        'ok'          => true,
        'enEspera'    => $enEspera,
        'disponibles' => $disponibles,
        'vendidosHoy' => (int) $hoy['vendidos'],
        'totalHoy'    => (float) $hoy['total'],
    ]);
}

function ventas_nueva(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $vehiculoId  = trim((string) ($c->cuerpo['vehiculoId'] ?? ''));
    $datosCliente = is_array($c->cuerpo['cliente'] ?? null) ? $c->cuerpo['cliente'] : [];

    $nombre     = trim((string) ($datosCliente['nombre'] ?? ''));
    $telefono   = telefonoUtil($datosCliente['telefono'] ?? null);
    $correo     = mb_strtolower(trim((string) ($datosCliente['correo'] ?? '')));
    $metodoPago = trim((string) ($datosCliente['metodoPago'] ?? ''));
    $solicitudId = $c->cuerpo['solicitudId'] ?? null;

    // 1) ¿La información del cliente está completa? -> 400
    $errores = [];
    if ($vehiculoId === '') {
        $errores['vehiculoId'] = 'Selecciona un vehículo.';
    }
    if ($nombre === '') {
        $errores['nombre'] = 'Ingresa el nombre del cliente.';
    }
    if ($telefono === '') {
        $errores['telefono'] = 'Ingresa un teléfono de contacto.';
    }
    if ($correo === '') {
        $errores['correo'] = 'Ingresa el correo electrónico.';
    } elseif (filter_var($correo, FILTER_VALIDATE_EMAIL) === false) {
        $errores['correo'] = 'El correo no tiene un formato válido.';
    }
    if ($metodoPago === '') {
        $errores['metodoPago'] = 'Elige un método de pago.';
    }

    if ($errores !== []) {
        error(400, 'DATOS_INCOMPLETOS', 'Faltan datos del cliente. Corrígelos y vuelve a intentar.', [
            'errores' => $errores,
        ]);
    }

    $pdo = $c->pdo;

    /** Cierra la transacción y responde con el error. `error()` termina el script. */
    $fallar = static function (PDO $pdo, int $estado, string $codigo, string $mensaje, array $extra = []): never {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        error($estado, $codigo, $mensaje, $extra);
    };

    $pdo->beginTransaction();

    try {
        // 2) ¿El vehículo existe y sigue disponible? -> 404 / 409
        // FOR UPDATE serializa dos vendedores que intenten vender lo mismo.
        $bloqueo = $pdo->prepare('SELECT id, estado FROM vehiculos WHERE codigo = :codigo FOR UPDATE');
        $bloqueo->execute(['codigo' => $vehiculoId]);
        $vehiculo = $bloqueo->fetch();

        if ($vehiculo === false) {
            $fallar($pdo, 404, 'VEHICULO_NO_ENCONTRADO', 'El vehículo no existe en el catálogo.');
        }

        $ficha = vehiculoPorCodigo($pdo, $vehiculoId);
        $modelo = nombreModelo($ficha);

        if ($ficha['estado'] === 'Vendido') {
            $fallar(
                $pdo,
                409,
                'VEHICULO_NO_DISPONIBLE',
                "El {$modelo} ya fue vendido. Se canceló el registro; elige otro vehículo."
            );
        }

        $pago = $pdo->prepare('SELECT id FROM metodos_pago WHERE nombre = :nombre LIMIT 1');
        $pago->execute(['nombre' => $metodoPago]);
        $metodo = $pago->fetch();

        if ($metodo === false) {
            $fallar($pdo, 400, 'DATOS_INCOMPLETOS', 'Método de pago no reconocido.', [
                'errores' => ['metodoPago' => 'Elige un método de pago válido.'],
            ]);
        }

        // La solicitud es opcional: si no existe, la venta se registra igual.
        $solicitud = null;
        if ($solicitudId !== null && ctype_digit((string) $solicitudId)) {
            $buscar = $pdo->prepare('SELECT id FROM solicitudes WHERE id = :id LIMIT 1');
            $buscar->execute(['id' => (int) $solicitudId]);
            $encontrada = $buscar->fetch();
            $solicitud = $encontrada === false ? null : (int) $encontrada['id'];
        }

        $clienteId = clienteParaVenta($pdo, $nombre, $telefono, $correo);
        $folio = folioUnico($pdo, 'VTA', 'ventas');

        // 3) Éxito: la venta y el cambio de estado son atómicos.
        $pdo->prepare(
            'INSERT INTO ventas
                (folio, vehiculo_id, solicitud_id, cliente_id, vendedor_id, metodo_pago_id, total)
             VALUES (:folio, :vehiculo, :solicitud, :cliente, :vendedor, :metodo, :total)'
        )->execute([
            'folio'     => $folio,
            'vehiculo'  => (int) $vehiculo['id'],
            'solicitud' => $solicitud,
            'cliente'   => $clienteId,
            'vendedor'  => $c->usuarioId(),
            'metodo'    => (int) $metodo['id'],
            'total'     => $ficha['precio'],
        ]);

        $pdo->prepare("UPDATE vehiculos SET estado = 'Vendido' WHERE id = :id")
            ->execute(['id' => (int) $vehiculo['id']]);

        if ($solicitud !== null) {
            $pdo->prepare(
                "UPDATE solicitudes
                    SET estado = 'Atendida',
                        vendedor_asignado_id = COALESCE(vendedor_asignado_id, :vendedor)
                  WHERE id = :id"
            )->execute(['vendedor' => $c->usuarioId(), 'id' => $solicitud]);
        }

        $pdo->commit();
    } catch (PDOException $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        // uq_ventas_vehiculo / uq_ventas_solicitud: otro vendedor ganó la carrera.
        if ($e->getCode() === '23000') {
            error(409, 'VEHICULO_NO_DISPONIBLE', 'Otro vendedor registró este vehículo primero. Elige otro.');
        }

        throw $e;
    }

    json([
        'ok'    => true,
        'venta' => [
            'folio'      => $folio,
            'vehiculo'   => $modelo,
            'cliente'    => $nombre,
            'metodoPago' => $metodoPago,
            'total'      => (float) $ficha['precio'],
        ],
    ], 201);
}
