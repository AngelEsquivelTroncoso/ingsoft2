<?php

declare(strict_types=1);

/**
 * GET  /vehiculos/buscar?q=
 * GET  /vehiculos/catalogo?q=&anio=   (público) — lo que el cliente puede elegir
 * GET  /vehiculos/disponibles      (vendedor, admin)
 * GET  /vehiculos/{codigo}
 * POST /vehiculos                  (vendedor, admin) — alta de unidad
 * GET  /imagenes                   (vendedor, admin) — fotos de la carpeta
 * GET  /almacen                    (vendedor, admin) — stock por modelo
 */

function vehiculos_buscar(Contexto $c): void
{
    $termino = trim((string) ($c->query['q'] ?? ''));

    if ($termino === '') {
        error(400, 'BUSQUEDA_VACIA', 'Escribe un término para buscar.');
    }

    // El comodín lo agregamos nosotros: lo que escriba el usuario es texto.
    $patron = '%' . addcslashes($termino, '%_\\') . '%';

    // Con prepares nativos (emulación apagada) un placeholder con nombre no
    // se puede repetir: uno distinto por cada LIKE.
    $consulta = $c->pdo->prepare(
        "SELECT v.codigo, v.precio,
                mo.modelo AS modelo, mo.version AS version, mo.anio AS anio,
                ma.nombre AS marca
           FROM vehiculos v
           JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
           JOIN marcas ma ON ma.id = mo.marca_id
          WHERE CONCAT_WS(' ', ma.nombre, mo.modelo, mo.version, mo.anio) LIKE :porModelo
             OR v.codigo LIKE :porCodigo
             OR CAST(mo.anio AS CHAR) LIKE :porAnio
          ORDER BY v.codigo"
    );
    $consulta->execute([
        'porModelo' => $patron,
        'porCodigo' => $patron,
        'porAnio'   => $patron,
    ]);
    $filas = $consulta->fetchAll();

    json([
        'ok'         => true,
        'total'      => count($filas),
        'resultados' => array_map(
            static fn (array $fila): array => [
                'id'     => $fila['codigo'],
                'modelo' => nombreModelo($fila),
                'anio'   => (int) $fila['anio'],
                'precio' => (float) $fila['precio'],
            ],
            $filas
        ),
    ]);
}

function vehiculos_disponibles(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $filas = $c->pdo->query(
        'SELECT v.codigo, v.km, v.precio, v.estado, v.imagen,
                v.condicion, v.garantia_meses,
                mo.modelo AS modelo, mo.version AS version, mo.anio AS anio,
                mo.motor, mo.transmision, mo.traccion, mo.cilindros, mo.rendimiento,
                ma.nombre AS marca
           FROM vehiculos v
           JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
           JOIN marcas ma ON ma.id = mo.marca_id
          WHERE v.estado = \'Disponible\'
          ORDER BY v.codigo'
    )->fetchAll();

    json([
        'ok'       => true,
        'vehiculos' => array_map('vehiculoJson', $filas),
    ]);
}

function vehiculos_ficha(Contexto $c): void
{
    $vehiculo = vehiculoPorCodigo($c->pdo, $c->params['codigo']);

    if ($vehiculo === null) {
        error(404, 'VEHICULO_NO_ENCONTRADO', 'El vehículo no existe en el catálogo.');
    }

    json(['ok' => true, 'vehiculo' => vehiculoJson($vehiculo)]);
}

/**
 * Stock por modelo. No hay contador: la vista cuenta unidades.
 * Un modelo sin unidades aparece con disponibles = 0.
 */
function almacen_listar(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $modelos = stockModelos($c->pdo);

    json([
        'ok'      => true,
        'modelos' => $modelos,
        'totales' => [
            'modelos'     => count($modelos),
            'disponibles' => array_sum(array_column($modelos, 'disponibles')),
            'vendidos'    => array_sum(array_column($modelos, 'vendidos')),
        ],
    ]);
}

/**
 * Catálogo público (sin sesión): lo que puede elegir un cliente.
 * Solo unidades Disponibles; el auto vendido desaparece de la lista.
 */
function vehiculos_catalogo(Contexto $c): void
{
    $termino = trim((string) ($c->query['q'] ?? ''));

    $anio = null;
    $anioPedido = trim((string) ($c->query['anio'] ?? ''));

    if ($anioPedido !== '') {
        if (!ctype_digit($anioPedido)) {
            error(400, 'FILTRO_INVALIDO', 'El año debe ser un número de cuatro dígitos.');
        }

        $anio = (int) $anioPedido;
    }

    $filas = catalogoVehiculos($c->pdo, $termino, $anio);

    json([
        'ok'        => true,
        'total'     => count($filas),
        'vehiculos' => array_map('vehiculoJson', $filas),
    ]);
}

/**
 * Fotos disponibles para elegir en el alta. Solo vendedor y admin:
 * es una herramienta del panel, no del catálogo público.
 */
function imagenes_listar(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    json([
        'ok'       => true,
        'imagenes' => imagenesDisponibles($c->config['imagenes_dir'], $c->config['imagenes_url']),
    ]);
}

/**
 * Alta de una unidad física en el almacén.
 *
 * El modelo (marca + modelo + versión + año) se crea si no existe: el
 * vendedor no tiene que dar de alta el catálogo antes de cargar el auto.
 * Con dos unidades iguales hay dos filas y el stock sube a 2.
 */
function vehiculos_crear(Contexto $c): void
{
    exigirSesion($c->usuario, $c->envioToken);
    exigirRol($c->usuario, ['vendedor', 'admin']);

    $marca   = trim((string) ($c->cuerpo['marca'] ?? ''));
    $modelo  = trim((string) ($c->cuerpo['modelo'] ?? ''));
    $version = trim((string) ($c->cuerpo['version'] ?? ''));
    $anio    = trim((string) ($c->cuerpo['anio'] ?? ''));
    $precio  = trim((string) ($c->cuerpo['precio'] ?? ''));
    $km      = trim((string) ($c->cuerpo['km'] ?? ''));
    // El código es opcional: si no viene, se genera CRX-{año}-{secuencia}.
    $codigo  = mb_strtoupper(trim((string) ($c->cuerpo['codigo'] ?? '')));

    // Ficha técnica: pertenece al MODELO. Solo se guarda si el modelo es
    // nuevo; si ya existe, se respeta la que está cargada.
    $motor       = trim((string) ($c->cuerpo['motor'] ?? ''));
    $transmision = trim((string) ($c->cuerpo['transmision'] ?? ''));
    $traccion    = trim((string) ($c->cuerpo['traccion'] ?? ''));
    $cilindros   = trim((string) ($c->cuerpo['cilindros'] ?? ''));
    $rendimiento = trim((string) ($c->cuerpo['rendimiento'] ?? ''));

    // Condición y garantía: pertenecen a ESTA unidad.
    $condicion     = trim((string) ($c->cuerpo['condicion'] ?? ''));
    $garantiaMeses = trim((string) ($c->cuerpo['garantiaMeses'] ?? ''));

    if ($condicion === '') {
        $condicion = 'Seminuevo';
    }

    $anioMaximo = (int) date('Y') + 1;
    $errores = [];

    if ($marca === '') {
        $errores['marca'] = 'Escribe la marca del vehículo.';
    } elseif (mb_strlen($marca) > 80) {
        $errores['marca'] = 'La marca no puede pasar de 80 caracteres.';
    }

    if ($modelo === '') {
        $errores['modelo'] = 'Escribe el modelo (por ejemplo, Versa).';
    } elseif (mb_strlen($modelo) > 100) {
        $errores['modelo'] = 'El modelo no puede pasar de 100 caracteres.';
    }

    if (mb_strlen($version) > 80) {
        $errores['version'] = 'La versión no puede pasar de 80 caracteres.';
    }

    if (!ctype_digit($anio) || (int) $anio < 1950 || (int) $anio > $anioMaximo) {
        $errores['anio'] = "El año debe estar entre 1950 y {$anioMaximo}.";
    }

    if (!is_numeric($precio) || (float) $precio <= 0) {
        $errores['precio'] = 'El precio debe ser mayor que cero.';
    }

    if ($km !== '' && (filter_var($km, FILTER_VALIDATE_INT) === false || (int) $km < 0)) {
        $errores['km'] = 'El kilometraje debe ser un número entero positivo.';
    }

    if ($codigo !== '' && preg_match('/^[A-Z0-9][A-Z0-9-]{2,29}$/', $codigo) !== 1) {
        $errores['codigo'] = 'El código debe tener entre 3 y 30 caracteres: letras, números y guiones.';
    }

    if (mb_strlen($motor) > 60) {
        $errores['motor'] = 'El motor no puede pasar de 60 caracteres.';
    }

    if (mb_strlen($transmision) > 60) {
        $errores['transmision'] = 'La transmisión no puede pasar de 60 caracteres.';
    }

    if (mb_strlen($traccion) > 40) {
        $errores['traccion'] = 'La tracción no puede pasar de 40 caracteres.';
    }

    if ($cilindros !== ''
        && (filter_var($cilindros, FILTER_VALIDATE_INT) === false
            || (int) $cilindros < 1 || (int) $cilindros > 16)) {
        $errores['cilindros'] = 'Los cilindros deben ser un número entre 1 y 16.';
    }

    if ($rendimiento !== ''
        && (!is_numeric($rendimiento) || (float) $rendimiento <= 0 || (float) $rendimiento > 50)) {
        $errores['rendimiento'] = 'El rendimiento debe ser un número entre 0 y 50 km/l.';
    }

    if (!in_array($condicion, ['Seminuevo', 'Usado certificado', 'Usado'], true)) {
        $errores['condicion'] = 'La condición debe ser Seminuevo, Usado certificado o Usado.';
    }

    if ($garantiaMeses !== ''
        && (filter_var($garantiaMeses, FILTER_VALIDATE_INT) === false
            || (int) $garantiaMeses < 0 || (int) $garantiaMeses > 120)) {
        $errores['garantiaMeses'] = 'La garantía debe ser un número de meses entre 0 y 120.';
    }

    // La foto no se sube: se elige de la carpeta del catálogo. Se valida
    // contra el disco, así que una ruta inventada no entra a la base.
    $imagenPedida = trim((string) ($c->cuerpo['imagen'] ?? ''));
    $imagen = $imagenPedida === ''
        ? null
        : imagenValida($imagenPedida, $c->config['imagenes_dir'], $c->config['imagenes_url']);

    if ($imagenPedida !== '' && $imagen === null) {
        $errores['imagen'] = 'Elige una foto de la carpeta del catálogo.';
    }

    if ($errores !== []) {
        error(400, 'DATOS_INCOMPLETOS', 'Faltan datos del vehículo. Corrígelos y vuelve a intentar.', [
            'errores' => $errores,
        ]);
    }

    $pdo = $c->pdo;

    if ($codigo !== '') {
        $duplicado = $pdo->prepare('SELECT 1 FROM vehiculos WHERE codigo = :codigo LIMIT 1');
        $duplicado->execute(['codigo' => $codigo]);

        if ($duplicado->fetch() !== false) {
            error(409, 'VEHICULO_DUPLICADO', "Ya existe una unidad con el código {$codigo}.");
        }
    }

    $pdo->beginTransaction();

    try {
        $marcaId  = marcaId($pdo, $marca);
        $modeloId = modeloId($pdo, $marcaId, $modelo, $version, (int) $anio, [
            'motor'       => textoONull($motor),
            'transmision' => textoONull($transmision),
            'traccion'    => textoONull($traccion),
            'cilindros'   => $cilindros === '' ? null : (int) $cilindros,
            'rendimiento' => $rendimiento === '' ? null : round((float) $rendimiento, 1),
        ]);

        $insertar = $pdo->prepare(
            "INSERT INTO vehiculos
                    (codigo, modelo_id, km, precio, imagen, condicion, garantia_meses, estado)
             VALUES (:codigo, :modelo, :km, :precio, :imagen, :condicion, :garantia, 'Disponible')"
        );

        $codigoFinal = $codigo;

        // Dos altas simultáneas del mismo año pueden pedir el mismo código
        // automático: ante el choque se regenera (máximo 5 intentos).
        for ($intento = 1; ; $intento++) {
            if ($codigoFinal === '') {
                $codigoFinal = codigoVehiculo($pdo, (int) $anio);
            }

            try {
                $insertar->execute([
                    'codigo'    => $codigoFinal,
                    'modelo'    => $modeloId,
                    'km'        => $km === '' ? 0 : (int) $km,
                    'precio'    => (float) $precio,
                    'imagen'    => $imagen,
                    'condicion' => $condicion,
                    'garantia'  => $garantiaMeses === '' ? null : (int) $garantiaMeses,
                ]);
                break;
            } catch (PDOException $excepcion) {
                if ($excepcion->getCode() !== '23000' || $codigo !== '' || $intento >= 5) {
                    throw $excepcion;
                }
                $codigoFinal = '';
            }
        }

        $pdo->commit();
    } catch (PDOException $excepcion) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        if ($excepcion->getCode() === '23000') {
            error(409, 'VEHICULO_DUPLICADO', 'Ya existe una unidad con ese código.');
        }

        throw $excepcion;
    }

    $vehiculo = vehiculoPorCodigo($pdo, $codigoFinal);

    json([
        'ok'       => true,
        'mensaje'  => 'Vehículo dado de alta en el almacén.',
        'vehiculo' => vehiculoJson($vehiculo),
    ], 201);
}
