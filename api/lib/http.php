<?php

declare(strict_types=1);

/**
 * Utilidades HTTP: respuestas JSON, lectura del cuerpo y CORS.
 */

/** Emite una respuesta JSON y termina la petición. */
function json(array $cuerpo, int $estado = 200): never
{
    if (!headers_sent()) {
        http_response_code($estado);
        header('Content-Type: application/json; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
    }

    echo json_encode(
        $cuerpo,
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
    );

    exit;
}

/**
 * Respuesta de error con el mismo formato que el servidor simulado:
 * { ok, codigo, mensaje } y, cuando aplica, { errores } por campo.
 */
function error(int $estado, string $codigo, string $mensaje, array $extra = []): never
{
    json(
        array_merge(
            ['ok' => false, 'codigo' => $codigo, 'mensaje' => $mensaje],
            $extra
        ),
        $estado
    );
}

/**
 * Cuerpo JSON de la petición. Devuelve [] si viene vacío.
 * Limita el tamaño para no aceptar payloads absurdos.
 */
function cuerpoJson(int $maximoBytes = 65536): array
{
    $crudo = file_get_contents('php://input');

    if ($crudo === false || $crudo === '') {
        return [];
    }

    if (strlen($crudo) > $maximoBytes) {
        error(413, 'CUERPO_DEMASIADO_GRANDE', 'El cuerpo de la petición es demasiado grande.');
    }

    $datos = json_decode($crudo, true);

    if (!is_array($datos)) {
        error(400, 'JSON_INVALIDO', 'El cuerpo de la petición no es JSON válido.');
    }

    return $datos;
}

/**
 * CORS para desarrollo con el sitio en otro puerto.
 * En producción (sitio y API bajo el mismo origen) el navegador ni siquiera
 * manda el header Origin, así que esto no interviene.
 */
function aplicarCors(array $origenesPermitidos): void
{
    $origen = $_SERVER['HTTP_ORIGIN'] ?? '';

    if ($origen !== '') {
        $esquema = (($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off') ? 'https' : 'http';
        $propio = $esquema . '://' . ($_SERVER['HTTP_HOST'] ?? '');

        if ($origen === $propio || in_array($origen, $origenesPermitidos, true)) {
            header('Access-Control-Allow-Origin: ' . $origen);
            header('Vary: Origin');
            header('Access-Control-Allow-Headers: Content-Type, Authorization');
            header('Access-Control-Allow-Methods: GET, POST, PATCH, OPTIONS');
            header('Access-Control-Max-Age: 600');
        }
    }

    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

/** Ruta pedida, relativa al directorio de la API ("/vehiculos/CRX-2018-014"). */
function rutaDePeticion(): string
{
    $script = str_replace('\\', '/', $_SERVER['SCRIPT_NAME'] ?? '/index.php');
    $base = rtrim(dirname($script), '/');

    $ruta = (string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

    if ($base !== '' && str_starts_with($ruta, $base)) {
        $ruta = substr($ruta, strlen($base));
    }

    return '/' . trim($ruta, '/');
}

/** Método HTTP normalizado. */
function metodoPeticion(): string
{
    return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
}
