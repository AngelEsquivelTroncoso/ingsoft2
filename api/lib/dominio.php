<?php

declare(strict_types=1);

/**
 * Traducción entre la base normalizada y el contrato JSON del frontend.
 *
 * El frontend no sabe que existe `vehiculos.codigo` ni `marcas`: recibe
 * siempre un vehículo con { id, modelo, anio, km, precio, estado }. Toda esa
 * traducción vive acá, en un solo lugar.
 */

/**
 * Nombre comercial a partir de una fila que trae marca, modelo, version y
 * anio: "Nissan" + "Sedán" + 2017 + "1.6L Automático" ->
 * "Nissan Sedán 2017 · 1.6L Automático".
 *
 * Recibe la fila completa a propósito: la versión y el año son fáciles de
 * olvidar en cada consulta, y el nombre se arma en un solo lugar.
 */
function nombreModelo(array $fila): ?string
{
    $partes = array_filter(
        [trim((string) ($fila['marca'] ?? '')), trim((string) ($fila['modelo'] ?? ''))],
        static fn (string $parte): bool => $parte !== ''
    );

    if ($partes === []) {
        return null;
    }

    if (($fila['anio'] ?? '') !== '') {
        $partes[] = (string) (int) $fila['anio'];
    }

    $nombre = implode(' ', $partes);
    $version = trim((string) ($fila['version'] ?? ''));

    return $version === '' ? $nombre : $nombre . ' · ' . $version;
}

/** Texto recortado y, si quedó vacío, NULL (el frontend muestra "No especificado"). */
function textoONull(mixed $valor): ?string
{
    $limpio = trim((string) ($valor ?? ''));

    return $limpio === '' ? null : $limpio;
}

/** Fila de vehiculos + modelos_vehiculo + marcas -> objeto `vehiculo`. */
function vehiculoJson(array $fila): array
{
    $imagen = isset($fila['imagen']) ? trim((string) $fila['imagen']) : '';

    return [
        'id'     => $fila['codigo'],
        'modelo' => nombreModelo($fila),
        'anio'   => (int) $fila['anio'],
        'km'     => (int) $fila['km'],
        'precio' => (float) $fila['precio'],
        'estado' => $fila['estado'],
        // Ruta relativa al sitio ('img/vehiculos/x.jpg') o null si no tiene
        // foto: el frontend pone el placeholder.
        'imagen' => $imagen === '' ? null : $imagen,
        // Ficha técnica del modelo: es la misma para todos los ejemplares.
        'motor'       => textoONull($fila['motor'] ?? null),
        'transmision' => textoONull($fila['transmision'] ?? null),
        'traccion'    => textoONull($fila['traccion'] ?? null),
        'cilindros'   => isset($fila['cilindros']) ? (int) $fila['cilindros'] : null,
        'rendimiento' => isset($fila['rendimiento']) ? (float) $fila['rendimiento'] : null,
        // Condición y garantía son de la unidad, no del modelo.
        'condicion'     => textoONull($fila['condicion'] ?? null),
        'garantiaMeses' => isset($fila['garantia_meses']) ? (int) $fila['garantia_meses'] : null,
    ];
}

/** SELECT de una unidad con su modelo y marca, por código de negocio. */
function vehiculoPorCodigo(PDO $pdo, string $codigo): ?array
{
    $consulta = $pdo->prepare(
        'SELECT v.codigo, v.km, v.precio, v.estado, v.imagen,
                v.condicion, v.garantia_meses,
                mo.modelo AS modelo, mo.version AS version, mo.anio AS anio,
                mo.motor, mo.transmision, mo.traccion, mo.cilindros, mo.rendimiento,
                ma.nombre AS marca
           FROM vehiculos v
           JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
           JOIN marcas ma ON ma.id = mo.marca_id
          WHERE v.codigo = :codigo
          LIMIT 1'
    );
    $consulta->execute(['codigo' => $codigo]);
    $fila = $consulta->fetch();

    return $fila === false ? null : $fila;
}

/** id de la marca, creándola si es nueva (collation CI evita duplicados). */
function marcaId(PDO $pdo, string $nombre): int
{
    $consulta = $pdo->prepare('SELECT id FROM marcas WHERE nombre = :nombre LIMIT 1');
    $consulta->execute(['nombre' => $nombre]);
    $fila = $consulta->fetch();

    if ($fila !== false) {
        return (int) $fila['id'];
    }

    $pdo->prepare('INSERT INTO marcas (nombre) VALUES (:nombre)')->execute(['nombre' => $nombre]);

    return (int) $pdo->lastInsertId();
}

/**
 * id del modelo (marca + nombre + versión + año), creándolo si es nuevo.
 *
 * La ficha técnica solo se escribe al CREAR el modelo: si ya existe, la
 * que está cargada no se pisa con la de un alta nueva (dos vendedores no
 * pueden dejar el mismo Versa con dos rendimientos distintos).
 */
function modeloId(
    PDO $pdo,
    int $marca,
    string $modelo,
    string $version,
    int $anio,
    array $ficha = []
): int {
    $consulta = $pdo->prepare(
        'SELECT id FROM modelos_vehiculo
          WHERE marca_id = :marca AND modelo = :modelo
            AND version = :version AND anio = :anio
          LIMIT 1'
    );
    $consulta->execute([
        'marca'   => $marca,
        'modelo'  => $modelo,
        'version' => $version,
        'anio'    => $anio,
    ]);
    $fila = $consulta->fetch();

    if ($fila !== false) {
        return (int) $fila['id'];
    }

    $pdo->prepare(
        'INSERT INTO modelos_vehiculo
                (marca_id, modelo, version, anio, motor, transmision, traccion, cilindros, rendimiento)
         VALUES (:marca, :modelo, :version, :anio, :motor, :transmision, :traccion, :cilindros, :rendimiento)'
    )->execute([
        'marca'       => $marca,
        'modelo'      => $modelo,
        'version'     => $version,
        'anio'        => $anio,
        'motor'       => $ficha['motor'] ?? null,
        'transmision' => $ficha['transmision'] ?? null,
        'traccion'    => $ficha['traccion'] ?? null,
        'cilindros'   => $ficha['cilindros'] ?? null,
        'rendimiento' => $ficha['rendimiento'] ?? null,
    ]);

    return (int) $pdo->lastInsertId();
}

/**
 * Código de la próxima unidad de ese año: CRX-2018-015.
 * El sufijo es el mayor que ya exista + 1, no COUNT: si se borra una
 * unidad, el siguiente código no choca con un hueco.
 */
function codigoVehiculo(PDO $pdo, int $anio): string
{
    $prefijo = 'CRX-' . $anio . '-';
    $consulta = $pdo->prepare('SELECT codigo FROM vehiculos WHERE codigo LIKE :patron');
    $consulta->execute(['patron' => $prefijo . '%']);

    $mayor = 0;
    foreach ($consulta->fetchAll(PDO::FETCH_COLUMN) as $existente) {
        $sufijo = substr((string) $existente, strlen($prefijo));

        if ($sufijo !== '' && ctype_digit($sufijo)) {
            $mayor = max($mayor, (int) $sufijo);
        }
    }

    return $prefijo . str_pad((string) ($mayor + 1), 3, '0', STR_PAD_LEFT);
}

/** Stock vigente por modelo, tal como lo devuelve la vista. */
function stockModelos(PDO $pdo): array
{
    $filas = $pdo->query(
        'SELECT modelo_id, marca, modelo, version, anio, disponibles, vendidos, total
           FROM v_stock_modelos
          ORDER BY marca ASC, modelo ASC, anio DESC'
    )->fetchAll();

    return array_map(
        static fn (array $fila): array => [
            'modeloId'    => (int) $fila['modelo_id'],
            'marca'       => $fila['marca'],
            'modelo'      => nombreModelo($fila),
            'anio'        => (int) $fila['anio'],
            'disponibles' => (int) $fila['disponibles'],
            'vendidos'    => (int) $fila['vendidos'],
            'total'       => (int) $fila['total'],
        ],
        $filas
    );
}

/**
 * Catálogo de fotos disponibles en el servidor.
 *
 * La carpeta es la única fuente de verdad: se lee del disco en cada
 * petición. Borrar un archivo lo saca del selector y una ruta inventada
 * no pasa la validación de `imagenValida()`.
 */
function imagenesDisponibles(string $dir, string $url): array
{
    if (!is_dir($dir)) {
        return [];
    }

    $imagenes = [];

    foreach (scandir($dir) ?: [] as $archivo) {
        if (!patronImagen($archivo) || !is_file($dir . '/' . $archivo)) {
            continue;
        }

        $imagenes[] = ['archivo' => $archivo, 'url' => $url . '/' . $archivo];
    }

    sort($imagenes);

    return $imagenes;
}

/** Nombre de archivo aceptado: minúsculas, números y guiones + extensión. */
function patronImagen(string $archivo): bool
{
    return preg_match('/^[a-z0-9][a-z0-9-]*\.(?:jpg|jpeg|png|webp)$/', $archivo) === 1;
}

/**
 * Ruta guardada ('img/vehiculos/x.jpg') -> ruta canónica, o NULL.
 *
 * No se confía en el string que manda el cliente: se exige el prefijo de la
 * carpeta, un nombre que cumpla el patrón y que el archivo exista. Con eso
 * '../api/config.php' y las rutas absolutas quedan afuera por construcción.
 */
function imagenValida(string $ruta, string $dir, string $url): ?string
{
    $prefijo = $url . '/';

    if (!str_starts_with($ruta, $prefijo)) {
        return null;
    }

    $archivo = substr($ruta, strlen($prefijo));

    if (!patronImagen($archivo) || !is_file($dir . '/' . $archivo)) {
        return null;
    }

    return $prefijo . $archivo;
}

/**
 * Catálogo público: solo unidades Disponibles, con filtros opcionales.
 * Un auto vendido no se puede elegir, así que no aparece.
 */
function catalogoVehiculos(PDO $pdo, string $termino = '', ?int $anio = null): array
{
    $sql = "SELECT v.codigo, v.km, v.precio, v.estado, v.imagen,
                   v.condicion, v.garantia_meses,
                   mo.modelo AS modelo, mo.version AS version, mo.anio AS anio,
                   mo.motor, mo.transmision, mo.traccion, mo.cilindros, mo.rendimiento,
                   ma.nombre AS marca
              FROM vehiculos v
              JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
              JOIN marcas ma ON ma.id = mo.marca_id
             WHERE v.estado = 'Disponible'";

    $parametros = [];

    if ($termino !== '') {
        $sql .= " AND CONCAT_WS(' ', ma.nombre, mo.modelo, mo.version, mo.anio) LIKE :termino";
        $parametros['termino'] = '%' . addcslashes($termino, '%_\\') . '%';
    }

    if ($anio !== null) {
        $sql .= ' AND mo.anio = :anio';
        $parametros['anio'] = $anio;
    }

    $sql .= ' ORDER BY mo.anio DESC, ma.nombre, mo.modelo';

    $consulta = $pdo->prepare($sql);
    $consulta->execute($parametros);

    return $consulta->fetchAll();
}

/**
 * Cliente asociado al usuario logueado. Lo crea si no existe.
 * El teléfono queda NULL porque el flujo web no lo pide.
 */
function clienteDeUsuario(PDO $pdo, array $usuario): int
{
    $porUsuario = $pdo->prepare('SELECT id, usuario_id FROM clientes WHERE usuario_id = :id LIMIT 1');
    $porUsuario->execute(['id' => (int) $usuario['id']]);
    $fila = $porUsuario->fetch();

    if ($fila === false) {
        $porCorreo = $pdo->prepare('SELECT id, usuario_id FROM clientes WHERE correo = :correo LIMIT 1');
        $porCorreo->execute(['correo' => $usuario['correo']]);
        $fila = $porCorreo->fetch();
    }

    if ($fila !== false) {
        // Cliente cargado a mano por un asesor: se vincula a la cuenta.
        if ($fila['usuario_id'] === null) {
            $pdo->prepare('UPDATE clientes SET usuario_id = :usuario WHERE id = :id')
                ->execute(['usuario' => (int) $usuario['id'], 'id' => (int) $fila['id']]);
        }

        return (int) $fila['id'];
    }

    $insertar = $pdo->prepare(
        'INSERT INTO clientes (usuario_id, nombre, telefono, correo)
         VALUES (:usuario, :nombre, NULL, :correo)'
    );
    $insertar->execute([
        'usuario' => (int) $usuario['id'],
        'nombre'  => $usuario['nombre'],
        'correo'  => $usuario['correo'],
    ]);

    return (int) $pdo->lastInsertId();
}

/**
 * Cliente de una venta. El correo es la clave natural: si ya existe se
 * actualizan los datos que el vendedor confirmó en el mostrador.
 */
function clienteParaVenta(PDO $pdo, string $nombre, string $telefono, string $correo): int
{
    $consulta = $pdo->prepare('SELECT id FROM clientes WHERE correo = :correo LIMIT 1');
    $consulta->execute(['correo' => $correo]);
    $fila = $consulta->fetch();

    if ($fila !== false) {
        $pdo->prepare('UPDATE clientes SET nombre = :nombre, telefono = :telefono WHERE id = :id')
            ->execute(['nombre' => $nombre, 'telefono' => $telefono, 'id' => (int) $fila['id']]);

        return (int) $fila['id'];
    }

    $pdo->prepare(
        'INSERT INTO clientes (usuario_id, nombre, telefono, correo)
         VALUES (NULL, :nombre, :telefono, :correo)'
    )->execute(['nombre' => $nombre, 'telefono' => $telefono, 'correo' => $correo]);

    return (int) $pdo->lastInsertId();
}

/**
 * Folio legible y único: CTO-123456, FIN-123456, SEG-123456, VTA-123456.
 * La tabla es un valor de una lista blanca (no viene del cliente).
 */
function folioUnico(PDO $pdo, string $prefijo, string $tabla): string
{
    $tablas = [
        'solicitudes'                 => 'folio',
        'solicitudes_financiamiento'  => 'folio',
        'cotizaciones_seguro'         => 'folio',
        'ventas'                      => 'folio',
    ];

    if (!isset($tablas[$tabla])) {
        throw new InvalidArgumentException('Tabla no permitida para folios: ' . $tabla);
    }

    $columna = $tablas[$tabla];
    $consulta = $pdo->prepare("SELECT 1 FROM {$tabla} WHERE {$columna} = :folio LIMIT 1");

    for ($intento = 0; $intento < 25; $intento++) {
        $folio = $prefijo . '-' . str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $consulta->execute(['folio' => $folio]);

        if ($consulta->fetch() === false) {
            return $folio;
        }
    }

    throw new RuntimeException('No se pudo generar un folio único.');
}

/** "Hace 12 min", "Hace 1 h", "Hace 2 días" a partir de un DATETIME. */
function haceCuanto(?string $fechaMysql): string
{
    if ($fechaMysql === null || $fechaMysql === '') {
        return '';
    }

    $segundos = max(0, time() - (int) strtotime($fechaMysql));

    if ($segundos < 60) {
        return 'Hace unos segundos';
    }

    $minutos = intdiv($segundos, 60);
    if ($minutos < 60) {
        return 'Hace ' . $minutos . ' min';
    }

    $horas = intdiv($minutos, 60);
    if ($horas < 24) {
        return $horas === 1 ? 'Hace 1 h' : 'Hace ' . $horas . ' h';
    }

    $dias = intdiv($horas, 24);

    return $dias === 1 ? 'Hace 1 día' : 'Hace ' . $dias . ' días';
}

/** SELECT compartido por la cola de solicitudes y la asignación. */
function consultaSolicitud(): string
{
    return 'SELECT s.id, s.folio, s.estado, s.creado_en,
                   c.nombre AS cliente, c.telefono, c.correo,
                   v.codigo, mo.modelo AS modelo, mo.version AS version,
                   mo.anio AS anio, ma.nombre AS marca
              FROM solicitudes s
              JOIN clientes c ON c.id = s.cliente_id
              LEFT JOIN vehiculos v ON v.id = s.vehiculo_id
              LEFT JOIN modelos_vehiculo mo ON mo.id = v.modelo_id
              LEFT JOIN marcas ma ON ma.id = mo.marca_id';
}

/** Fila de la cola -> objeto `solicitud` del contrato. */
function solicitudJson(array $fila): array
{
    $telefono = trim((string) ($fila['telefono'] ?? ''));

    return [
        'id'             => (int) $fila['id'],
        'folio'          => $fila['folio'],
        'cliente'        => $fila['cliente'],
        'telefono'       => $telefono !== '' ? $telefono : '—',
        'correo'         => $fila['correo'],
        'vehiculoId'     => $fila['codigo'],
        'vehiculoModelo' => nombreModelo($fila),
        'recibida'       => haceCuanto($fila['creado_en']),
        'estado'         => $fila['estado'],
    ];
}

/** El formulario del vendedor puede traer el "—" de la tabla: no es un teléfono. */
function telefonoUtil(?string $telefono): string
{
    $limpio = trim((string) $telefono);

    return $limpio === '—' ? '' : $limpio;
}
