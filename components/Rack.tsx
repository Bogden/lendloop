// Original line art. The hooks and silhouettes are drawn on a 24-unit peg grid.
export function Rack() {
  return (
    <svg className="rack" viewBox="0 0 440 270" fill="none" aria-hidden="true">
      <defs>
        <pattern id="pegs" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="12" cy="12" r="2.5" fill="#9bc5ae" />
        </pattern>
      </defs>
      <rect x="4" y="4" width="432" height="262" rx="34" fill="#d8eddf" />
      <rect x="4" y="4" width="432" height="262" rx="34" fill="url(#pegs)" />
      <g
        stroke="#123d36"
        strokeWidth="4"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        {/* Carpenter's square */}
        <path d="M44 38h31v155h92v30H44Z" fill="#fffef8" />
        <path
          d="M44 58h13m-13 16h7m-7 16h13m-13 16h7m-7 16h13m-13 16h7m-7 16h13m-13 16h7m-7 16h13m8 37v-11m17 11v-6m17 6v-11m17 11v-6m17 6v-11m17 11v-6"
          strokeWidth="3"
        />
        <circle cx="60" cy="48" r="3" fill="#123d36" />
        {/* Claw hammer */}
        <g transform="rotate(-13 132 99)">
          <path d="M124 64h18v100a9 9 0 0 1-18 0Z" fill="#f7cb54" />
          <path d="M122 112h22v52q-1 13-11 13t-11-13Z" fill="#f39161" />
          <path
            d="M103 43h40q21 0 34 28l-29-9-6 12h-20l-5-10h-14Z"
            fill="#fffef8"
          />
          <path d="M96 39h11v29H96Z" fill="#3a8170" />
          <path d="M130 122v38" stroke="#ffc691" strokeWidth="3" />
        </g>
        {/* Cordless drill */}
        <path d="M175 92h28v6h-28l-7-3Z" fill="#fffef8" />
        <path d="M204 82h19v26h-19l-6-8V90Z" fill="#366e60" />
        <path d="M217 75h25v40h-25z" fill="#fffef8" />
        <path d="M225 83v24m8-24v24" strokeWidth="3" />
        <path d="M246 112h29v23h-11q-18-7-18-23Z" fill="#275a50" />
        <path
          d="M242 69h56q22 0 22 23v8q0 16-15 21l-8 4 9 57h-39l-5-54q-1-11-20-11Z"
          fill="#f9cd59"
        />
        <path
          d="m300 121-10 3 7 44h-21l-3-24m6-63h24m-19 9h19m-15 9h15"
          strokeWidth="3"
        />
        <path d="M244 110h23l11 7" strokeWidth="3" />
        <path d="M259 176h48l14 14v24h-76v-20Z" fill="#367364" />
        <path d="M245 202h76v12h-76Z" fill="#123d36" />
        <path d="M256 194h14" stroke="#fffef8" />
        <circle cx="258" cy="92" r="8" fill="#fffef8" />
        {/* Garden trowel */}
        <path d="M361 42q10-9 20 0l-1 61q-8 9-18 0Z" fill="#f39161" />
        <circle cx="371" cy="52" r="3" fill="#123d36" />
        <path d="M366 107h10v32h-10z" fill="#fffef8" />
        <path d="M348 144q23-21 46 0 4 42-23 80-27-36-23-80Z" fill="#fffef8" />
        <path d="M371 149v49" stroke="#80b8a1" />
        <path d="M189 198v9m0 0h9M180 54v8m0 0h9M324 30v8m0 0h9M108 102v8m0 0h9" />
      </g>
    </svg>
  );
}
