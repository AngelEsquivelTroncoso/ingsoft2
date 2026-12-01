<?php

declare(strict_types=1);

/**
 * POST /auth/login
 * POST /auth/registro
 * GET  /auth/sesion
 * POST /auth/cerrar-sesion
 */

/** Largo mínimo de la contraseña, en caracteres. */
const AUTH_PASSWORD_MIN = 8;

/**
 * bcrypt ignora en silencio todo lo que pase de 72 bytes: si se aceptara más,
 * dos contraseñas distintas podrían validar igual. El tope se mide en bytes.
 */
const AUTH_PASSWORD_MAX_BYTES = 72;

/** Datos del usuario que pueden viajar al cliente. Nunca el hash. */
function auth_usuario_publico(array $usuario): array
{
    return [
        'id'     => (int) $usuario['id'],
        'nombre' => $usuario['nombre'],
        'correo' => $usuario['correo'],
        'rol'    => $usuario['rol'],
    ];
}

/** Emite una sesión para el usuario y devuelve el token. */
function auth_emitir_sesion(PDO $pdo, int $usuarioId, int $horas): string
{
    $token = bin2hex(random_bytes(32));
    $expira = date('Y-m-d H:i:s', time() + 3600 * $horas);

    // Higiene: las sesiones vencidas del mismo usuario no sirven para nada.
    $pdo->prepare('DELETE FROM sesiones WHERE usuario_id = :id AND expira_en <= NOW()')
        ->execute(['id' => $usuarioId]);

    $pdo->prepare(
        'INSERT INTO sesiones (usuario_id, token, expira_en)
         VALUES (:usuario, :token, :expira)'
    )->execute([
        'usuario' => $usuarioId,
        'token'   => $token,
        'expira'  => $expira,
    ]);

    return $token;
}

function auth_login(Contexto $c): void
{
    $correo = mb_strtolower(trim((string) ($c->cuerpo['correo'] ?? '')));
    $password = (string) ($c->cuerpo['password'] ?? '');

    if ($correo === '' || $password === '') {
        error(401, 'CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos.');
    }

    $consulta = $c->pdo->prepare(
        'SELECT id, nombre, correo, rol, password_hash
           FROM usuarios
          WHERE correo = :correo
          LIMIT 1'
    );
    $consulta->execute(['correo' => $correo]);
    $usuario = $consulta->fetch();

    // Mismo mensaje para correo inexistente y contraseña incorrecta:
    // no se filtra qué dato falló.
    if ($usuario === false || !password_verify($password, $usuario['password_hash'])) {
        error(401, 'CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos.');
    }

    // Migración transparente si algún día cambia el algoritmo.
    if (password_needs_rehash($usuario['password_hash'], PASSWORD_DEFAULT)) {
        $c->pdo->prepare('UPDATE usuarios SET password_hash = :hash WHERE id = :id')
            ->execute([
                'hash' => password_hash($password, PASSWORD_DEFAULT),
                'id'   => (int) $usuario['id'],
            ]);
    }

    $token = auth_emitir_sesion(
        $c->pdo,
        (int) $usuario['id'],
        (int) $c->config['sesion_horas']
    );

    json([
        'ok'      => true,
        'token'   => $token,
        'usuario' => auth_usuario_publico($usuario),
    ]);
}

/**
 * POST /auth/registro
 *
 * Alta pública de clientes. El rol NO se lee del cuerpo: la única cuenta que
 * puede crearse por acá es de cliente, y el vendedor/admin se crea por fuera
 * (seed o panel de administración).
 */
function auth_registro(Contexto $c): void
{
    $nombre = trim((string) ($c->cuerpo['nombre'] ?? ''));
    $correo = mb_strtolower(trim((string) ($c->cuerpo['correo'] ?? '')));
    $password = (string) ($c->cuerpo['password'] ?? '');

    $errores = [];

    if (mb_strlen($nombre) < 3 || mb_strlen($nombre) > 120) {
        $errores['nombre'] = 'Escribe tu nombre (entre 3 y 120 caracteres).';
    }

    if (!filter_var($correo, FILTER_VALIDATE_EMAIL) || mb_strlen($correo) > 150) {
        $errores['correo'] = 'El correo electrónico no es válido.';
    }

    if (mb_strlen($password) < AUTH_PASSWORD_MIN) {
        $errores['password'] = 'La contraseña debe tener al menos '
            . AUTH_PASSWORD_MIN . ' caracteres.';
    } elseif (strlen($password) > AUTH_PASSWORD_MAX_BYTES) {
        $errores['password'] = 'La contraseña no puede superar los '
            . AUTH_PASSWORD_MAX_BYTES . ' bytes.';
    }

    if ($errores !== []) {
        error(400, 'DATOS_INCOMPLETOS', 'Revisa los datos del formulario.', [
            'errores' => $errores,
        ]);
    }

    // Pre-chequeo para no depender del mensaje de MySQL. La colación
    // utf8mb4_unicode_ci del UNIQUE ignora mayúsculas, igual que esta consulta
    // (el correo ya va en minúsculas).
    $existente = $c->pdo->prepare('SELECT id FROM usuarios WHERE correo = :correo LIMIT 1');
    $existente->execute(['correo' => $correo]);

    if ($existente->fetch() !== false) {
        error(409, 'CORREO_YA_REGISTRADO', 'Ya existe una cuenta con ese correo.', [
            'errores' => ['correo' => 'Ya existe una cuenta con ese correo.'],
        ]);
    }

    try {
        $c->pdo->prepare(
            'INSERT INTO usuarios (nombre, correo, password_hash)
             VALUES (:nombre, :correo, :hash)'
        )->execute([
            'nombre' => $nombre,
            'correo' => $correo,
            'hash'   => password_hash($password, PASSWORD_DEFAULT),
        ]);
    } catch (PDOException $excepcion) {
        // Carrera entre el pre-chequeo y el INSERT: el UNIQUE decide.
        if ($excepcion->getCode() === '23000') {
            error(409, 'CORREO_YA_REGISTRADO', 'Ya existe una cuenta con ese correo.', [
                'errores' => ['correo' => 'Ya existe una cuenta con ese correo.'],
            ]);
        }

        throw $excepcion;
    }

    $usuario = [
        'id'     => (int) $c->pdo->lastInsertId(),
        'nombre' => $nombre,
        'correo' => $correo,
        'rol'    => 'cliente',
    ];

    json([
        'ok'      => true,
        'token'   => auth_emitir_sesion(
            $c->pdo,
            $usuario['id'],
            (int) $c->config['sesion_horas']
        ),
        'usuario' => $usuario,
    ], 201);
}

function auth_sesion(Contexto $c): void
{
    // El prototipo responde siempre SESION_INVALIDA acá (haya o no header).
    if ($c->usuario === null) {
        error(401, 'SESION_INVALIDA', 'La sesión expiró o no es válida.');
    }

    json([
        'ok'      => true,
        'usuario' => auth_usuario_publico($c->usuario),
    ]);
}

function auth_cerrar(Contexto $c): void
{
    $token = tokenDePeticion();

    if ($token !== null) {
        $c->pdo->prepare('DELETE FROM sesiones WHERE token = :token')
            ->execute(['token' => $token]);
    }

    // Idempotente: cerrar dos veces no es un error.
    json(['ok' => true, 'mensaje' => 'Sesión cerrada correctamente.']);
}
