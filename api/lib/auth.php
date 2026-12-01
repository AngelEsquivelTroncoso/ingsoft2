<?php

declare(strict_types=1);

/**
 * Autenticación por token opaco.
 *
 * El token lo emite el servidor (32 bytes aleatorios en hexadecimal) y vive
 * en la tabla `sesiones`. El frontend solo lo guarda y lo reenvía como
 * "Authorization: Bearer <token>"; nunca lo fabrica.
 */

/** Token del header Authorization, o null si no vino. */
function tokenDePeticion(): ?string
{
    $crudo = $_SERVER['HTTP_AUTHORIZATION'] ?? '';

    // Algunos SAPIs no exponen el header como HTTP_AUTHORIZATION.
    if ($crudo === '' && function_exists('getallheaders')) {
        foreach (getallheaders() as $nombre => $valor) {
            if (strcasecmp((string) $nombre, 'Authorization') === 0) {
                $crudo = (string) $valor;
                break;
            }
        }
    }

    if (!preg_match('/^Bearer\s+([A-Fa-f0-9]{32,128})$/', trim($crudo), $partes)) {
        return null;
    }

    return $partes[1];
}

/** Usuario dueño de un token vigente, o null. */
function usuarioPorToken(PDO $pdo, ?string $token): ?array
{
    if ($token === null) {
        return null;
    }

    $consulta = $pdo->prepare(
        'SELECT u.id, u.nombre, u.correo, u.rol
           FROM sesiones s
           JOIN usuarios u ON u.id = s.usuario_id
          WHERE s.token = :token
            AND s.expira_en > NOW()
          LIMIT 1'
    );
    $consulta->execute(['token' => $token]);
    $fila = $consulta->fetch();

    return $fila === false ? null : $fila;
}

/**
 * 401 si no hay sesión. Distingue "no mandaste token" de "tu token no sirve",
 * igual que el prototipo: SIN_SESION vs SESION_INVALIDA.
 */
function exigirSesion(?array $usuario, bool $envioToken): void
{
    if ($usuario !== null) {
        return;
    }

    if ($envioToken) {
        error(401, 'SESION_INVALIDA', 'La sesión expiró o no es válida.');
    }

    error(401, 'SIN_SESION', 'Necesitás iniciar sesión para continuar.');
}

/** 403 si el rol no está autorizado. */
function exigirRol(array $usuario, array $roles): void
{
    if (in_array($usuario['rol'], $roles, true)) {
        return;
    }

    error(
        403,
        'ACCESO_DENEGADO',
        sprintf('Tu rol (%s) no tiene permiso para esta operación.', $usuario['rol'])
    );
}
