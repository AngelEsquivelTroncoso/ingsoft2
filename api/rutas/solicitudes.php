<?php

declare(strict_types=1);

/**
 * POST  /ventas/contacto             (autenticado)
 * POST  /financiamiento/solicitudes  (autenticado)
 * POST  /seguros/cotizaciones        (autenticado)
 * GET   /solicitudes                 (vendedor, admin)
 * PATCH /solicitudes/{id}/asignar    (vendedor, admin)
 */

function solicitudes_contacto(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);

    $codigo = trim((string) ($c->cuerpo['vehiculoId'] ?? ''));
    $vehiculo = $codigo !== '' ? vehiculoPorCodigo($c->pdo, $codigo) : null;

    $canal = (string) ($c->cuerpo['canal'] ?? 'web');
    if (!in_array($canal, ['web', 'telefono', 'presencial'], true)) {
        $canal = 'web';
    }

    $clienteId = clienteDeUsuario($c->pdo, $c->usuario);
    $folio = folioUnico($c->pdo, 'CTO', 'solicitudes');

    // Si el código no existe, el subselect deja vehiculo_id en NULL:
    // la solicitud queda como "Sin preferencia" en vez de fallar.
    $c->pdo->prepare(
        "INSERT INTO solicitudes (folio, vehiculo_id, cliente_id, canal, estado)
         VALUES (
            :folio,
            (SELECT id FROM vehiculos WHERE codigo = :codigo),
            :cliente,
            :canal,
            'En espera'
         )"
    )->execute([
        'folio'   => $folio,
        'codigo'  => $codigo,
        'cliente' => $clienteId,
        'canal'   => $canal,
    ]);

    $modelo = $vehiculo === null ? null : nombreModelo($vehiculo);

    json([
        'ok'     => true,
        'folio'  => $folio,
        'mensaje' => $modelo !== null
            ? "Un asesor se comunicará contigo por el {$modelo}."
            : 'Un asesor se comunicará contigo pronto para revisar opciones y agendar una prueba de manejo.',
    ], 201);
}

function solicitudes_financiamiento(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);

    $codigo = trim((string) ($c->cuerpo['vehiculoId'] ?? ''));
    $vehiculo = $codigo !== '' ? vehiculoPorCodigo($c->pdo, $codigo) : null;

    if ($vehiculo === null) {
        error(400, 'DATOS_INCOMPLETOS', 'Selecciona el vehículo a financiar.', [
            'errores' => ['vehiculoId' => 'Selecciona un vehículo.'],
        ]);
    }

    $clienteId = clienteDeUsuario($c->pdo, $c->usuario);
    $folio = folioUnico($c->pdo, 'FIN', 'solicitudes_financiamiento');

    // enganche y plazo quedan NULL: el sitio todavía no los captura.
    $c->pdo->prepare(
        'INSERT INTO solicitudes_financiamiento (folio, vehiculo_id, cliente_id)
         VALUES (
            :folio,
            (SELECT id FROM vehiculos WHERE codigo = :codigo),
            :cliente
         )'
    )->execute(['folio' => $folio, 'codigo' => $codigo, 'cliente' => $clienteId]);

    json([
        'ok'     => true,
        'folio'  => $folio,
        'mensaje' => 'Tu solicitud de financiamiento fue enviada a las entidades financieras aliadas.',
    ], 201);
}

function solicitudes_seguro(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);

    $codigo = trim((string) ($c->cuerpo['vehiculoId'] ?? ''));
    $vehiculo = $codigo !== '' ? vehiculoPorCodigo($c->pdo, $codigo) : null;

    if ($vehiculo === null) {
        error(400, 'DATOS_INCOMPLETOS', 'Selecciona el vehículo a asegurar.', [
            'errores' => ['vehiculoId' => 'Selecciona un vehículo.'],
        ]);
    }

    $clienteId = clienteDeUsuario($c->pdo, $c->usuario);
    $folio = folioUnico($c->pdo, 'SEG', 'cotizaciones_seguro');

    // cobertura queda NULL: el formulario del sitio no la pide.
    $c->pdo->prepare(
        'INSERT INTO cotizaciones_seguro (folio, vehiculo_id, cliente_id)
         VALUES (
            :folio,
            (SELECT id FROM vehiculos WHERE codigo = :codigo),
            :cliente
         )'
    )->execute(['folio' => $folio, 'codigo' => $codigo, 'cliente' => $clienteId]);

    json([
        'ok'     => true,
        'folio'  => $folio,
        'mensaje' => 'Estamos cotizando tu seguro con las aseguradoras. Recibirás las opciones por correo.',
    ], 201);
}

function solicitudes_listar(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $filas = $c->pdo->query(
        consultaSolicitud() . "
          WHERE s.estado <> 'Atendida'
          ORDER BY s.creado_en DESC, s.id DESC"
    )->fetchAll();

    json([
        'ok'          => true,
        'solicitudes' => array_map('solicitudJson', $filas),
    ]);
}

function solicitudes_asignar(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $id = (string) $c->params['id'];

    if (!ctype_digit($id)) {
        error(404, 'SOLICITUD_NO_ENCONTRADA', 'La solicitud no existe.');
    }

    $consulta = $c->pdo->prepare(consultaSolicitud() . ' WHERE s.id = :id LIMIT 1');
    $consulta->execute(['id' => (int) $id]);
    $fila = $consulta->fetch();

    if ($fila === false) {
        error(404, 'SOLICITUD_NO_ENCONTRADA', 'La solicitud no existe.');
    }

    // No le robamos la solicitud a otro vendedor: solo se asigna si estaba libre.
    $c->pdo->prepare(
        "UPDATE solicitudes
            SET estado = 'En atención',
                vendedor_asignado_id = COALESCE(vendedor_asignado_id, :vendedor)
          WHERE id = :id"
    )->execute(['vendedor' => $c->usuarioId(), 'id' => (int) $id]);

    $consulta->execute(['id' => (int) $id]);

    json(['ok' => true, 'solicitud' => solicitudJson($consulta->fetch())]);
}
