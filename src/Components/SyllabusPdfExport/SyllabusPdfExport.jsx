import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "../../utility/supabaseClient";
import { useReactToPrint } from "react-to-print";
import alteLogo from "../../assets/alte/altelogo.png";

import "./style.css";

export default function SyllabusPdfExport() {
  const { syllabusId } = useParams();

  const [formTitle, setFormTitle] = useState("");
  const [sections, setSections] = useState([]);
  const [university, setUniversity] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const contentRef = useRef(null);

  /* =========================================
     CLONE
  ========================================= */

  const cloneSections = (data) => {
    if (!Array.isArray(data)) return [];

    return JSON.parse(JSON.stringify(data));
  };

  /* =========================================
     SECTION HELPERS
  ========================================= */

  const isCustomLayout = (section) =>
    section?.type === "custom-layout" || section?.tableId === "custom-layout";

  /* =========================================
     GET COLUMN COUNT
  ========================================= */

  const getColumnCount = (section) => {
    if (!section?.cells?.length) return 1;

    let maxColumns = 1;

    section.cells.forEach((row) => {
      let rowColumns = 0;

      row.forEach((cell) => {
        if (cell.isFullWidth) {
          rowColumns = Math.max(
            rowColumns,
            section.cells[1]?.length || row.length || 1,
          );
        } else {
          rowColumns += cell.colSpan || 1;
        }
      });

      maxColumns = Math.max(maxColumns, rowColumns);
    });

    return maxColumns;
  };

  /* =========================================
     GET COLUMN WIDTHS
  ========================================= */

  const getColumnWidths = (section) => {
    const columnCount = getColumnCount(section);

    if (
      Array.isArray(section?.columnWidths) &&
      section.columnWidths.length === columnCount
    ) {
      return section.columnWidths;
    }

    if (columnCount <= 1) return [100];

    const firstColumnWidth = 30;
    const remainingWidth = 100 - firstColumnWidth;

    return Array.from({ length: columnCount }, (_, index) =>
      index === 0 ? firstColumnWidth : remainingWidth / (columnCount - 1),
    );
  };

  /* =========================================
     APPLY INSTANCE OVERRIDES
  ========================================= */

  const applyOverrides = (baseSections, overrides) => {
    const result = cloneSections(baseSections);

    if (!overrides || typeof overrides !== "object") {
      return result;
    }

    result.forEach((section) => {
      if (isCustomLayout(section)) return;

      const sectionOverrides = overrides[section.id];

      if (!sectionOverrides) return;

      Object.entries(sectionOverrides).forEach(([cellPosition, override]) => {
        const [rowIndex, cellIndex] = cellPosition.split("-").map(Number);

        const targetCell = section.cells?.[rowIndex]?.[cellIndex];

        if (!targetCell) return;

        if (
          override &&
          typeof override === "object" &&
          !Array.isArray(override)
        ) {
          if ("value" in override) {
            targetCell.value = override.value;
          }

          if ("checked" in override) {
            targetCell.checked = override.checked;
          }
        } else {
          targetCell.value = override;
        }
      });
    });

    return result;
  };

  /* =========================================
     FETCH
  ========================================= */

  useEffect(() => {
    const fetchSyllabus = async () => {
      try {
        setLoading(true);
        setError(null);

        const { data: profForm, error: profFormError } = await supabase
          .from("prof_forms")
          .select("*")
          .eq("id", syllabusId)
          .single();

        if (profFormError) {
          throw new Error(profFormError.message);
        }

        if (!profForm) {
          throw new Error("Professor syllabus not found.");
        }

        setFormTitle(profForm.title || "Syllabus");
        setUniversity(profForm.university || "");

        /* -----------------------------------------
           USE SAVED PROFESSOR CONTENT
        ----------------------------------------- */

        if (Array.isArray(profForm.content) && profForm.content.length > 0) {
          setSections(cloneSections(profForm.content));
          setLoading(false);
          return;
        }

        /* -----------------------------------------
           GET ORIGINAL INSTANCE
        ----------------------------------------- */

        if (!profForm.origin_id) {
          throw new Error("This professor form has no origin_id.");
        }

        const { data: instance, error: instanceError } = await supabase
          .from("syllabus_forms")
          .select("*")
          .eq("id", profForm.origin_id)
          .single();

        if (instanceError) {
          throw new Error(instanceError.message);
        }

        if (!instance) {
          throw new Error("Origin syllabus instance not found.");
        }

        setUniversity(profForm.university || instance.university || "");

        /* -----------------------------------------
           GET MAIN SYLLABUS IF THIS IS AN INSTANCE
        ----------------------------------------- */

        let baseContent = instance.content || [];

        if (instance.syllabus_type === "instance" && instance.parent_id) {
          const { data: mainSyllabus, error: mainError } = await supabase
            .from("syllabus_forms")
            .select("content")
            .eq("id", instance.parent_id)
            .single();

          if (mainError) {
            throw new Error(mainError.message);
          }

          if (!mainSyllabus) {
            throw new Error("Main syllabus not found.");
          }

          baseContent = mainSyllabus.content || [];
        }

        /* -----------------------------------------
           APPLY OVERRIDES
        ----------------------------------------- */

        const resolvedContent = applyOverrides(
          baseContent,
          instance.overrides || {},
        );

        setSections(resolvedContent);
        setLoading(false);
      } catch (err) {
        console.error("Export error:", err);
        setError(err.message || "Failed to load syllabus.");
        setLoading(false);
      }
    };

    if (syllabusId) {
      fetchSyllabus();
    } else {
      setError("No syllabus ID provided.");
      setLoading(false);
    }
  }, [syllabusId]);

  /* =========================================
     PRINT
  ========================================= */

  const handlePrint = useReactToPrint({
    contentRef,
    documentTitle: formTitle || "syllabus",
    onAfterPrint: () => {
      console.log("Print done");
    },
  });

  /* =========================================
     RENDER CUSTOM CONTENT BLOCK
  ========================================= */

  const renderCustomBlock = (block, contentIndex) => {
    if (!block) return null;

    /* -----------------------------------------
       TEXT BLOCK
    ----------------------------------------- */

    if (block.type === "text") {
      return (
        <div
          key={block.id || contentIndex}
          className="custom-layout-text-block"
        >
          {block.value || <em>&nbsp;</em>}
        </div>
      );
    }

    /* -----------------------------------------
       NESTED TABLE BLOCK
    ----------------------------------------- */

    if (block.type === "table") {
      return (
        <div
          key={block.id || contentIndex}
          className="custom-layout-table-block"
        >
          <table className="syllabus-table custom-layout-nested-table">
            {Array.isArray(block.columnWidths) &&
              block.columnWidths.length > 0 && (
                <colgroup>
                  {block.columnWidths.map((width, index) => (
                    <col key={index} style={{ width: `${width}%` }} />
                  ))}
                </colgroup>
              )}

            <tbody>
              {(block.rows || []).map((row, rowIndex) => (
                <tr
                  key={rowIndex}
                  style={{
                    breakInside: "avoid",
                    pageBreakInside: "avoid",
                  }}
                >
                  {row.map((cell, colIndex) => (
                    <td
                      key={colIndex}
                      rowSpan={cell.rowSpan || 1}
                      colSpan={cell.colSpan || 1}
                      className={`
                        table-cell
                        ${cell.isTitle ? "title-cell" : ""}
                        ${cell.isSecondary ? "secondary-cell" : ""}
                      `}
                      style={{
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                        wordBreak: "break-word",
                        boxSizing: "border-box",
                        padding: "6px 8px",
                        verticalAlign: "top",
                      }}
                    >
                      {cell.isCheckbox ? (
                        <div className="export-checkbox">
                          <input
                            type="checkbox"
                            checked={cell.checked || false}
                            readOnly
                          />
                        </div>
                      ) : (
                        cell.value || <em>&nbsp;</em>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    return null;
  };

  /* =========================================
     RENDER CUSTOM SECTION
  ========================================= */

  const renderCustomSection = (section, sectionIndex) => {
    return (
      <div
        key={section.id || sectionIndex}
        className="export-custom-layout"
        style={{
          breakInside: "avoid",
          pageBreakInside: "avoid",
        }}
      >
        <table className="custom-layout-outer-table">
          <tbody>
            <tr>
              {/* LEFT HEADER CELL */}

              <td className="custom-layout-header-cell">
                {section.header || <em>&nbsp;</em>}
              </td>

              {/* RIGHT CONTENT CELL */}

              <td className="custom-layout-content-cell">
                <div className="custom-layout-content-block">
                  {(section.content || []).map((block, contentIndex) =>
                    renderCustomBlock(block, contentIndex),
                  )}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  };

  /* =========================================
     RENDER NORMAL SECTION
  ========================================= */

  const renderNormalSection = (section, sectionIndex) => {
    if (!section.cells?.length) return null;

    const columnWidths = getColumnWidths(section);

    return (
      <table
        className="syllabus-table"
        key={section.id || sectionIndex}
        style={{
          width: "100%",
          tableLayout: "fixed",
          borderCollapse: "collapse",
        }}
      >
        <colgroup>
          {columnWidths.map((width, columnIndex) => (
            <col key={columnIndex} style={{ width: `${width}%` }} />
          ))}
        </colgroup>

        <tbody>
          {section.cells.map((row, rowIndex) => (
            <tr
              key={rowIndex}
              style={{
                breakInside: "avoid",
                pageBreakInside: "avoid",
              }}
            >
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  rowSpan={cell.rowSpan || 1}
                  colSpan={
                    cell.isFullWidth
                      ? section.cells[1]?.length || 1
                      : cell.colSpan || 1
                  }
                  className={`
                    table-cell
                    ${cell.isTitle ? "title-cell" : ""}
                    ${cell.isFullWidth ? "wide-cell" : ""}
                    ${cell.isSecondary ? "secondary-cell" : ""}
                    ${cell.isFullHeight ? "full-height-cell" : ""}
                  `}
                  style={{
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                    overflowWrap: "anywhere",
                    boxSizing: "border-box",
                    padding: "6px 8px",
                    verticalAlign: "top",
                  }}
                >
                  {cell.isCheckbox ? (
                    <div className="export-checkbox">
                      <input
                        type="checkbox"
                        checked={cell.checked || false}
                        readOnly
                      />
                    </div>
                  ) : (
                    cell.value || <em>&nbsp;</em>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  /* =========================================
     LOADING
  ========================================= */

  if (loading) {
    return <p>Loading...</p>;
  }

  /* =========================================
     ERROR
  ========================================= */

  if (error) {
    return <p style={{ color: "red" }}>{error}</p>;
  }

  /* =========================================
     UI
  ========================================= */

  return (
    <div className="export-screen">
      <button onClick={handlePrint} className="dwnld-btn">
        Download PDF
      </button>

      <div ref={contentRef} className="export-wrapper">
        {/* =====================================
            REPEATING ALTE HEADER
        ===================================== */}

        {university === "ALTE" && (
          <div className="export-header">
            <img src={alteLogo} alt="ALTE University" />
          </div>
        )}

        {/* =====================================
            REPEATING ALTE FOOTER
        ===================================== */}

        {university === "ALTE" && (
          <div className="export-footer">
            <span>
              {" "}
              COPYRIGHT © LLC ALTE UNIVERSITY. THE MATERIALS GIVEN IN THIS
              SYLLABUS ARE INDICATED FOR PERSONAL AND EDUCATIONAL PURPOSES ONLY.
              PRIOR WRITTEN PERMISSION MUST BE OBTAINED FROM LLC ALTE UNIVERSITY
              FOR USE IN ANY ACADEMIC PROGRAM(S), TRAINING(S) OR/AND FOR OTHER
              PURPOSES | ᲡᲐᲐᲕᲢᲝᲠᲝ ᲣᲤᲚᲔᲑᲐ © ᲨᲞᲡ ᲐᲚᲢᲔ ᲣᲜᲘᲕᲔᲠᲡᲘᲢᲔᲢᲘ - ᲡᲘᲚᲐᲑᲣᲡᲨᲘ
              ᲛᲝᲪᲔᲛᲣᲚᲘ ᲛᲐᲡᲐᲚᲔᲑᲘ ᲛᲘᲗᲘᲗᲔᲑᲣᲚᲘᲐ ᲛᲮᲝᲚᲝᲓ ᲞᲘᲠᲐᲓᲘ ᲛᲝᲮᲛᲐᲠᲔᲑᲘᲡᲐ ᲓᲐ
              ᲡᲐᲒᲐᲜᲛᲐᲜᲐᲗᲚᲔᲑᲚᲝ ᲛᲘᲖᲐᲜᲘᲡᲗᲕᲘᲡ.
            </span>
          </div>
        )}

        {/* =====================================
            FIRST PAGE
        ===================================== */}

        <div className="first-page page">
          <div className="title-container">
            <h1 className="form-title">{formTitle}</h1>
          </div>
        </div>

        {/* =====================================
            SYLLABUS PAGES
        ===================================== */}

        <div className="other-pages page">
          {sections.map((section, sectionIndex) => {
            if (isCustomLayout(section)) {
              if (!section.content?.length) return null;

              return renderCustomSection(section, sectionIndex);
            }

            return renderNormalSection(section, sectionIndex);
          })}
        </div>
      </div>
    </div>
  );
}
