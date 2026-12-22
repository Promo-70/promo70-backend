{
  description = "Karsys API: development shell (Node 26, pnpm 12, PostgreSQL client, MinIO)";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      pnpmVersion = "12.25.1";
    in
    {
      devShells = forAllSystems (
        pkgs:
        let
          # Node 26 when this nixpkgs has it; otherwise the newest one available.
          nodejs = pkgs.nodejs_26 or pkgs.nodejs_latest;
        in
        {
          default = pkgs.mkShell {
            packages = [
              nodejs
              pkgs.postgresql_18 # psql, pg_dump
              pkgs.openssl # openssl rand -base64 48, and the Prisma engines
              pkgs.git
              pkgs.jq
              pkgs.minio # local S3-compatible storage without Docker: minio-dev (below)
              pkgs.minio-client # mc: buckets and files in MinIO or Cloudflare R2
              (pkgs.writeShellScriptBin "minio-dev" ''
                # MinIO on :9000 (console :9001) with the bucket of .env.example; data in .nix/minio.
                # Same defaults as the minio service of docker-compose.yml. Stop it with Ctrl+C.
                export MINIO_ROOT_USER="''${STORAGE_ACCESS_KEY:-karsys}"
                export MINIO_ROOT_PASSWORD="''${STORAGE_SECRET_KEY:-karsys-secret}"
                bucket="''${STORAGE_BUCKET:-karsys-files}"
                mkdir -p "$PWD/.nix/minio"
                ${pkgs.minio}/bin/minio server "$PWD/.nix/minio" --console-address :9001 &
                server=$!
                trap 'kill $server' INT TERM
                until ${pkgs.minio-client}/bin/mc alias set local http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1; do
                  sleep 1
                done
                ${pkgs.minio-client}/bin/mc mb --ignore-existing "local/$bucket"
                wait $server
              '')
            ];

            # Prisma downloads its engines at install time; on NixOS they need openssl at run time.
            LD_LIBRARY_PATH = pkgs.lib.optionalString pkgs.stdenv.isLinux (
              pkgs.lib.makeLibraryPath [ pkgs.openssl ]
            );

            shellHook = ''
              # pnpm pinned to the version in package.json (packageManager), installed inside the
              # project: Node 25+ no longer ships corepack and nixpkgs may carry another pnpm.
              export NPM_CONFIG_PREFIX="$PWD/.nix/npm"
              export PATH="$NPM_CONFIG_PREFIX/bin:$PWD/node_modules/.bin:$PATH"
              if [ "$(pnpm --version 2>/dev/null)" != "${pnpmVersion}" ]; then
                echo "Installing pnpm ${pnpmVersion} in .nix/npm ..."
                npm install -g "pnpm@${pnpmVersion}" --silent >/dev/null
              fi
              echo "karsys: node $(node --version), pnpm $(pnpm --version)"
            '';
          };
        }
      );

      formatter = forAllSystems (pkgs: pkgs.nixfmt-rfc-style or pkgs.nixfmt);
    };
}
