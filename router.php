<?php

declare(strict_types=1);

/**
 * Router para el servidor embebido de PHP (desarrollo sin Apache):
 *
 *   php -S localhost:8000 router.php
 *
 * Sirve el sitio estático y manda /api/* al front controller. Con Apache
 * esto no hace falta: lo resuelve api/.htaccess.
 */

$ruta = (string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/');

if ($ruta === '/api' || str_starts_with($ruta, '/api/')) {
    // rutaDePeticion() calcula la ruta quitando el directorio de SCRIPT_NAME.
    $_SERVER['SCRIPT_NAME'] = '/api/index.php';

    require __DIR__ . '/api/index.php';

    return true;
}

// Cualquier otro path se sirve como archivo estático (index.html, style.css...).
return false;
