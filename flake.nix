{
  description = "Karsys API: development shell (Node 26, pnpm 12, PostgreSQL client)";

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
