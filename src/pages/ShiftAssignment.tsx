import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  createShift,
  getShiftOptions,
  type ShiftOptionAttendant,
  type ShiftOptionNozzle,
} from "../api";
import { currentStationId } from "../store/configStore";
import { useAuthStore } from "../store/authStore";
import { useDailyStore } from "../store/dailyStore";
import { localDateString } from "../utils/dates";

interface Assignment {
  nozzle: ShiftOptionNozzle;
  attendantId: string;
}

export default function ShiftAssignment() {
  const stationId = currentStationId();

  const [date, setDate] = useState(localDateString());

  const navigate = useNavigate();
  const userName = useAuthStore((s) => s.user?.fullName);
  const loadShift = useDailyStore((s) => s.loadShift);
  const [createdShiftId, setCreatedShiftId] = useState<number | null>(null);

  const [shift, setShift] = useState<
    "MORNING" | "AFTERNOON" | "NIGHT"
  >("MORNING");

  const [, setNozzles] = useState<
    ShiftOptionNozzle[]
  >([]);

  const [attendants, setAttendants] = useState<
    ShiftOptionAttendant[]
  >([]);

  const [assignments, setAssignments] = useState<
    Assignment[]
  >([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadOptions() {
      try {
        setLoading(true);
        setError("");

        const data = await getShiftOptions(
          stationId
        );

        setNozzles(data.nozzles);
        setAttendants(data.attendants);

        setAssignments(
          data.nozzles.map((nozzle) => ({
            nozzle,
            attendantId: "",
          }))
        );
      } catch (err) {
        console.error(err);

        setError(
          err instanceof Error
            ? err.message
            : "Failed to load shift data"
        );
      } finally {
        setLoading(false);
      }
    }

    loadOptions();
  }, []);

  function updateAttendant(
    nozzleId: number,
    attendantId: string
  ) {
    setAssignments((current) =>
      current.map((assignment) =>
        assignment.nozzle.id === nozzleId
          ? {
              ...assignment,
              attendantId,
            }
          : assignment
      )
    );
  }

  async function handleSave() {
    const selectedAssignments =
      assignments.filter(
        (assignment) =>
          assignment.attendantId !== ""
      );

    if (selectedAssignments.length === 0) {
      alert(
        "Please assign at least one attendant before saving."
      );
      return;
    }

    try {
      setSaving(true);
      setError("");
      setCreatedShiftId(null);

      const response = await createShift({
        stationId,
        shiftDate: date,
        shiftType: shift,
        managerId: null,
        assignments:
          selectedAssignments.map(
            (assignment) => ({
              nozzleId: assignment.nozzle.id,
              attendantId: Number(
                assignment.attendantId
              ),
            })
          ),
      });

      setCreatedShiftId(response.data.id);
      void loadShift(response.data.id);
    } catch (err) {
      console.error(err);

      setError(
        err instanceof Error
          ? err.message
          : "Failed to save shift"
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">

      <div>
        <h1 className="text-2xl font-bold sm:text-3xl text-white">
          Shift Assignment
        </h1>

        <p className="text-gray-400">
          Assign attendants to nozzles.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">
          {error}
        </div>
      )}

      {createdShiftId !== null && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-green-500/30 bg-green-500/10 p-4">
          <p className="text-green-300">Shift saved. Its readings are entered in Daily Entry.</p>
          <button
            type="button"
            onClick={() => navigate(`/daily-entry?shift=${createdShiftId}`)}
            className="rounded-xl bg-green-600 px-5 py-2 font-semibold text-on-accent hover:bg-green-500"
          >
            Enter readings
          </button>
        </div>
      )}

      <div className="grid grid-cols-3 gap-4 rounded-2xl bg-surface p-4 sm:p-6">

        <label className="text-sm text-gray-400">
          <span className="mb-1 block">Date</span>
          <input
            type="date"
            value={date}
            onChange={(e) => { setDate(e.target.value); setCreatedShiftId(null); }}
            className="w-full rounded-xl bg-bg p-3 text-white"
          />
        </label>

        <label className="text-sm text-gray-400">
          <span className="mb-1 block">Shift</span>
          <select
          value={shift}
          onChange={(e) => {
            setCreatedShiftId(null);
            setShift(
              e.target.value as
                | "MORNING"
                | "AFTERNOON"
                | "NIGHT"
            );
          }}
          className="w-full rounded-xl bg-bg p-3 text-white"
        >
          <option value="MORNING">
            Morning
          </option>

          <option value="AFTERNOON">
            Afternoon
          </option>

          <option value="NIGHT">
            Night
          </option>
        </select>
        </label>

        <div className="text-sm text-gray-400">
          <span className="mb-1 block">Opened by</span>
          <p className="rounded-xl bg-bg p-3 text-white">{userName}</p>
        </div>

      </div>

      <div className="rounded-2xl bg-surface p-4 sm:p-6">

        {loading ? (
          <div className="py-12 text-center text-gray-400">
            Loading pumps and nozzles...
          </div>
        ) : (
          <table className="stack-table w-full">

            <thead>
              <tr className="border-b border-gray-700 text-gray-400">

                <th className="py-3 text-left">
                  Nozzle
                </th>

                <th className="text-left">
                  Fuel
                </th>

                <th className="text-left">
                  Attendant
                </th>

              </tr>
            </thead>

            <tbody>

              {assignments.map(
                (assignment) => (

                  <tr
                    key={assignment.nozzle.id}
                    className="border-b border-gray-800"
                  >

                    <td className="py-4 text-white">
                      {assignment.nozzle.nozzle_name}
                    </td>

                    <td className="stack-end text-green-400">
                      {assignment.nozzle.fuel_type_name}
                    </td>

                    <td data-label="Attendant" className="stack-full">

                      <select
                        value={
                          assignment.attendantId
                        }
                        onChange={(e) =>
                          updateAttendant(
                            assignment.nozzle.id,
                            e.target.value
                          )
                        }
                        className="w-full rounded-lg bg-bg p-3 text-white"
                      >

                        <option value="">
                          Select Attendant
                        </option>

                        {attendants.map(
                          (person) => (

                            <option
                              key={person.id}
                              value={person.id}
                            >
                              {person.full_name}
                            </option>

                          )
                        )}

                      </select>

                    </td>

                  </tr>

                )
              )}

            </tbody>

          </table>
        )}

      </div>

      <button
        onClick={handleSave}
        disabled={
          saving ||
          loading ||
          attendants.length === 0
        }
        className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {saving
          ? "Saving..."
          : "Save Shift Assignment"}
      </button>

      {attendants.length === 0 &&
        !loading && (
          <p className="text-sm text-yellow-400">
            No active attendants are registered
            for this station yet. Add attendants
            before creating a shift assignment.
          </p>
        )}

    </div>
  );
}