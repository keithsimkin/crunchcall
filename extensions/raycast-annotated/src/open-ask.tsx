import { Action, ActionPanel, Detail, Form, showToast, Toast } from "@raycast/api";
import { useState } from "react";
import { ask } from "./api";

export default function OpenAsk() {
  const [answer, setAnswer] = useState("");
  const [asking, setAsking] = useState(false);

  if (answer) {
    return <Detail markdown={answer} />;
  }

  return (
    <Form
      isLoading={asking}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="Ask"
            onSubmit={async (values: { question?: string }) => {
              const question = (values.question || "").trim();
              if (!question) return;
              setAsking(true);
              try {
                const result = await ask(question);
                setAnswer(result.text || "I do not see that in your cloud meetings yet.");
              } catch (error) {
                const message = error instanceof Error ? error.message : "Request failed";
                await showToast({ style: Toast.Style.Failure, title: "Ask failed", message });
              } finally {
                setAsking(false);
              }
            }}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea id="question" title="Question" placeholder="What did we decide about pricing?" />
    </Form>
  );
}
